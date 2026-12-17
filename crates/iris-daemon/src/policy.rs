//! Fullscreen pause and battery frame cap.
//!
//! The sampler thread owns the probes. This module only reads the published
//! snapshot and decides what the frame loop should do.

use std::time::{Duration, Instant};

use iris_core::{TelemetryReport, WallpaperConfig};
use iris_render::{TelemetryFrame, TelemetryUniforms};
use iris_telemetry::{Hub, TelemetrySnapshot};

/// What one slot should do after a context sample.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ContextStep {
    /// Leave the slot as it is.
    Hold,
    /// Pause because a fullscreen app is in front.
    AutoPause,
    /// The fullscreen app left. Resume a slot this policy paused.
    AutoResume,
}

/// `want_pause` is the fullscreen policy for this wallpaper.
pub(crate) fn context_step(
    user_paused: bool,
    auto_paused: bool,
    playing: bool,
    want_pause: bool,
) -> ContextStep {
    if user_paused {
        return ContextStep::Hold;
    }
    if want_pause {
        if playing {
            return ContextStep::AutoPause;
        }
        return ContextStep::Hold;
    }
    if auto_paused {
        ContextStep::AutoResume
    } else {
        ContextStep::Hold
    }
}

/// Should this wallpaper pause now?
///
/// A locked screen or a suspended machine pauses with no setting checked:
/// the desktop is invisible then, so drawing only wastes power. A
/// fullscreen or occluded window pauses only when both the daemon and
/// this wallpaper allow it.
pub(crate) fn want_pause(
    daemon_fullscreen: bool,
    daemon_game: bool,
    config: &WallpaperConfig,
    fullscreen: bool,
    locked: bool,
    suspended: bool,
) -> bool {
    locked
        || suspended
        || (fullscreen
            && ((daemon_fullscreen && config.pause_on_fullscreen)
                || (daemon_game && config.pause_on_game)))
}

/// Active presentation cap. On battery the wallpaper cap and `battery_fps` both apply.
pub(crate) fn effective_fps(config: &WallpaperConfig, on_battery: bool) -> Option<u32> {
    let battery = if on_battery { config.battery_fps } else { None };
    match (config.fps_cap, battery) {
        (Some(cap), Some(battery_cap)) => Some(cap.min(battery_cap)),
        (Some(cap), None) => Some(cap),
        (None, Some(battery_cap)) => Some(battery_cap),
        (None, None) => None,
    }
}

/// Linear gain actually sent to an audio source: muted always means silence.
pub(crate) fn effective_gain(muted: bool, volume: f32) -> f32 {
    if muted {
        0.0
    } else {
        volume.clamp(0.0, 1.0)
    }
}

/// Smaller of two optional caps. `None` means "no cap".
pub(crate) fn min_cap(a: Option<u32>, b: Option<u32>) -> Option<u32> {
    match (a, b) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(cap), None) | (None, Some(cap)) => Some(cap),
        (None, None) => None,
    }
}

/// Delay before the next frame for an active cap.
///
/// A cap of 30 means the loop wakes 30 times a second, not 60. Uncapped
/// runs at 60 Hz, and nothing wakes faster than that, so a 240 Hz monitor
/// does not turn the daemon into a busy loop.
pub(crate) fn frame_period(cap: Option<u32>) -> Duration {
    // A cap of 0 means "no cap" everywhere else in the app, so it runs at
    // the uncapped rate here too.
    let period = match cap {
        Some(cap) if cap > 0 => Duration::from_secs_f64(1.0 / f64::from(cap)),
        _ => Duration::from_millis(16),
    };
    period.max(Duration::from_millis(16))
}

/// Time left before the cap window opens, or `None` when a frame is due.
///
/// A cap of 0 means "no cap" everywhere else, so it is not a one-second delay.
pub(crate) fn cap_wait(last: Option<Instant>, cap: Option<u32>) -> Option<Duration> {
    let cap = cap.filter(|cap| *cap > 0)?;
    let last = last?;
    let minimum = Duration::from_secs_f64(1.0 / f64::from(cap));
    let elapsed = last.elapsed();
    (elapsed < minimum).then(|| minimum - elapsed)
}

/// True when `last` is still inside the cap window.
pub(crate) fn under_cap(last: Option<Instant>, cap: Option<u32>) -> bool {
    cap_wait(last, cap).is_some()
}

/// Shader inputs, linearly blended by time since the last poll.
pub(crate) fn telemetry_frame(hub: &Hub) -> TelemetryFrame {
    TelemetryFrame {
        previous: uniforms(&hub.previous()),
        current: uniforms(&hub.snapshot()),
        blend: hub.blend(Instant::now()),
    }
}

/// IPC body for `get_telemetry`.
pub(crate) fn report(hub: &Hub) -> TelemetryReport {
    let snap = hub.snapshot();
    TelemetryReport {
        cpu: snap.cpu_global,
        cores: snap.cpu_cores,
        ram_used: snap.ram_used,
        ram_total: snap.ram_total,
        ram_fraction: snap.ram_fraction,
        net_rx: snap.net_rx_rate,
        net_tx: snap.net_tx_rate,
        battery: snap.battery_level,
        on_battery: snap.on_battery,
        charging: snap.charging,
        fullscreen: hub.is_fullscreen_app_active(),
        engine_cpu: snap.engine_cpu,
        engine_ram_used: snap.engine_ram_used,
    }
}

fn uniforms(snap: &TelemetrySnapshot) -> TelemetryUniforms {
    TelemetryUniforms {
        cpu_global: snap.cpu_global,
        ram_fraction: snap.ram_fraction,
        net_rx_rate: snap.net_rx_rate,
        net_tx_rate: snap.net_tx_rate,
        battery_level: snap.battery_level,
        is_on_battery: u32::from(snap.on_battery),
        padding: [0.0, 0.0],
        cpu_cores: snap.cpu_cores,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iris_core::{MonitorTarget, ScaleMode, WallpaperSource};
    use std::path::PathBuf;

    #[test]
    fn frame_period_follows_the_cap_and_never_goes_faster_than_60hz() {
        assert_eq!(frame_period(None), Duration::from_millis(16));
        let thirty = frame_period(Some(30));
        assert!(
            thirty >= Duration::from_micros(33_000) && thirty <= Duration::from_micros(33_400),
            "30 fps should be about 33.3 ms, got {thirty:?}"
        );
        assert_eq!(frame_period(Some(10)), Duration::from_millis(100));
        // A cap above the display rate is clamped to 60 Hz.
        assert_eq!(frame_period(Some(240)), Duration::from_millis(16));
        assert_eq!(frame_period(Some(0)), Duration::from_millis(16));
        assert_eq!(frame_period(Some(1)), Duration::from_secs(1));
    }

    #[test]
    fn min_cap_keeps_the_strictest_limit() {
        assert_eq!(min_cap(None, None), None);
        assert_eq!(min_cap(Some(30), None), Some(30));
        assert_eq!(min_cap(None, Some(15)), Some(15));
        assert_eq!(min_cap(Some(60), Some(15)), Some(15));
        assert_eq!(min_cap(Some(15), Some(60)), Some(15));
    }

    fn config(fps: Option<u32>, battery: Option<u32>) -> WallpaperConfig {
        WallpaperConfig {
            id: "id".to_owned(),
            source: WallpaperSource::Image {
                path: PathBuf::from("still.png"),
            },
            target: MonitorTarget::All,
            playback: iris_core::Playback {
                rate: 1.0,
                looping: true,
                muted: true,
            },
            audio_reactive: false,
            volume: 1.0,
            fps_cap: fps,
            scale: ScaleMode::Fill,
            pause_on_fullscreen: true,
            pause_on_game: false,
            react_to_mouse: true,
            battery_fps: battery,
            render_scale: 1.0,
            battery_static: false,
            gpu_preference: iris_core::GpuPreference::Auto,
        }
    }

    #[test]
    fn battery_cap_is_the_lower_of_the_two_limits() {
        assert_eq!(effective_fps(&config(Some(60), Some(15)), true), Some(15));
        assert_eq!(effective_fps(&config(Some(10), Some(15)), true), Some(10));
        assert_eq!(effective_fps(&config(Some(60), Some(15)), false), Some(60));
        assert_eq!(effective_fps(&config(None, None), true), None);
    }

    #[test]
    fn cap_wait_handles_zero_and_returns_remaining_time() {
        assert_eq!(cap_wait(None, None), None);
        assert_eq!(cap_wait(Some(Instant::now()), None), None);
        assert_eq!(cap_wait(Some(Instant::now()), Some(0)), None);
        assert_eq!(cap_wait(None, Some(30)), None);
        let wait = cap_wait(Some(Instant::now()), Some(30)).expect("inside cap window");
        assert!(wait <= Duration::from_secs_f64(1.0 / 30.0), "{wait:?}");
        assert!(wait > Duration::ZERO);
        assert!(!under_cap(Some(Instant::now()), Some(0)));
        assert!(under_cap(Some(Instant::now()), Some(30)));
    }

    #[test]
    fn a_user_pause_is_left_alone_when_fullscreen_ends() {
        assert_eq!(context_step(true, false, false, false), ContextStep::Hold);
        assert_eq!(
            context_step(false, true, false, false),
            ContextStep::AutoResume
        );
        assert_eq!(
            context_step(false, false, true, true),
            ContextStep::AutoPause
        );
    }

    #[test]
    fn fullscreen_requires_both_the_daemon_and_the_wallpaper() {
        let mut wallpaper = config(None, None);
        assert!(want_pause(true, true, &wallpaper, true, false, false));
        wallpaper.pause_on_fullscreen = false;
        assert!(!want_pause(true, true, &wallpaper, true, false, false));
        assert!(!want_pause(true, true, &wallpaper, false, false, false));
    }

    #[test]
    fn lock_and_suspend_pause_without_any_setting() {
        let wallpaper = config(None, None);
        assert!(want_pause(false, false, &wallpaper, false, true, false));
        assert!(want_pause(false, false, &wallpaper, false, false, true));
        assert!(!want_pause(false, false, &wallpaper, false, false, false));
    }

    #[test]
    fn muted_wallpapers_get_zero_gain() {
        assert_eq!(effective_gain(true, 0.8), 0.0);
        assert_eq!(effective_gain(false, 0.8), 0.8);
        assert_eq!(effective_gain(false, 1.5), 1.0);
    }
}
