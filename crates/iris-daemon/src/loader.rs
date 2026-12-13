//! Web wallpaper classification and the per-frame bridge.
//!
//! Image, video, and scene sources stay on the GPU loader. A directory whose
//! `project.json` says `"type": "web"`, or a directory that is only an
//! `index.html`, is opened as a [`iris_web::WebWallpaperInstance`].

use std::time::{Duration, Instant};

use iris_core::{log_dir, RunState, ScaleMode, WallpaperConfig, WallpaperSource};
use iris_scene::AudioFftData;
use iris_telemetry::TelemetrySnapshot;

use crate::error::Error;

/// One web wallpaper bound to a monitor. The webview is not a GPU slot.
pub(crate) struct WebSlot {
    pub index: u32,
    pub connector: String,
    pub primary: bool,
    pub config: WallpaperConfig,
    pub state: RunState,
    pub message: Option<String>,
    pub user_paused: bool,
    pub auto_paused: bool,
    /// Set when the slot is created. The load probe compares entry page
    /// results against this instant for a short window only.
    pub opened_at: Instant,
    /// True once the entry page is known to have loaded (or the probe
    /// window passed with no finished event on a platform that never
    /// fires one), so the probe stops asking.
    pub load_ok: bool,
    pub instance: iris_web::WebWallpaperInstance,
}

/// `Some` when `source` should skip the GPU loader.
pub(crate) fn web_project(source: &WallpaperSource) -> Result<Option<iris_web::WebProject>, Error> {
    let path = match source {
        WallpaperSource::Package { path } | WallpaperSource::SceneDirectory { path } => path,
        _ => return Ok(None),
    };
    iris_web::detect(path).map_err(Error::from)
}

/// Loose video file as a generated WebView2 page, with this config's
/// playback settings baked in. Used only when the native decoder cannot
/// open the file (VP9/AV1 on Windows). `None` for non-video sources and
/// for extensions the generated page cannot serve.
pub(crate) fn video_fallback_project(
    config: &WallpaperConfig,
) -> Result<Option<iris_web::WebProject>, Error> {
    let WallpaperSource::Video { path } = &config.source else {
        return Ok(None);
    };
    let scale = match config.scale {
        ScaleMode::Fill => "fill",
        ScaleMode::Fit => "fit",
        ScaleMode::Stretch => "stretch",
        ScaleMode::Center => "center",
    };
    let settings = iris_web::VideoPageSettings {
        scale,
        looping: config.playback.looping,
        muted: config.playback.muted,
        rate: config.playback.rate,
    };
    iris_web::video_file_project(path, Some(settings)).map_err(Error::from)
}

/// The web project for a saved config, falling back to the video page for
/// loose video files. Used by hotplug/reconnect, where `apply`'s
/// native-decode attempt is not repeated.
pub(crate) fn web_project_or_fallback(
    config: &WallpaperConfig,
) -> Result<Option<iris_web::WebProject>, Error> {
    match web_project(&config.source)? {
        Some(project) => Ok(Some(project)),
        None => video_fallback_project(config),
    }
}

/// Error shown when neither the native decoder nor WebView2 can play a
/// video file. Names the free Microsoft Store extensions to install.
pub(crate) fn codec_error(native: &Error, web: &Error) -> Error {
    Error::Load(format!(
        "This computer cannot play this video codec (VP9/AV1). \
         Install the Microsoft VP9 Video Extensions ({}) or AV1 Video Extensions ({}) \
         from the Microsoft Store, then try again. (Native: {native}; WebView2: {web})",
        iris_web::VP9_CODEC_URL,
        iris_web::AV1_CODEC_URL,
    ))
}

/// How long [probe_entry] waits for the entry page to finish loading
/// before it reports the wallpaper as failed.
pub(crate) const ENTRY_LOAD_TIMEOUT: Duration = Duration::from_secs(10);

/// Watch one web slot whose page may still be blank.
///
/// `finished` means the entry page loaded. `blocked` means navigation to
/// it was refused or its file was missing, which fails immediately without
/// waiting. If neither arrives within [`ENTRY_LOAD_TIMEOUT`] the page is
/// stuck blank (the old v0.1.5 bug), so report it as failed.
pub(crate) fn probe_entry(slot: &mut WebSlot, finished: bool, blocked: bool) {
    if slot.state != RunState::Playing || slot.load_ok {
        return;
    }
    if finished {
        slot.load_ok = true;
        return;
    }
    if blocked || slot.opened_at.elapsed() >= ENTRY_LOAD_TIMEOUT {
        slot.load_ok = true;
        slot.state = RunState::Failed;
        slot.message = Some(format!(
            "This web wallpaper did not load (blank page). See the log folder \"{}\" for details.",
            log_dir().display()
        ));
        tracing::warn!("{}", slot.message.as_deref().unwrap_or_default());
    }
}

/// Push the latest spectrum and telemetry while the slot is playing.
///
/// Also pushes the effective FPS cap (wallpaper cap, lowered on battery) so
/// the page can throttle video and GIF. `set_fps_cap` drops repeats.
pub(crate) fn drive(slot: &mut WebSlot, audio: &AudioFftData, telemetry: &TelemetrySnapshot) {
    let finished = slot.instance.entry_finished();
    let blocked = slot.instance.entry_blocked();
    probe_entry(slot, finished, blocked);
    if slot.state != RunState::Playing {
        return;
    }
    let cap = crate::policy::effective_fps(&slot.config, telemetry.on_battery);
    slot.instance.set_fps_cap(cap);
    if slot.config.audio_reactive {
        slot.instance.push_audio(&audio.bands_16, &audio.bands_64);
    } else {
        slot.instance.push_audio(&[0.0; 16], &[0.0; 64]);
    }
    slot.instance.push_telemetry(telemetry);
}

/// Status text for a web wallpaper that plays behind the desktop icons.
pub(crate) const NOTE_PLAYING: &str = "Playing on the desktop, behind your icons.";
/// Status text for a web wallpaper that is paused.
pub(crate) const NOTE_PAUSED: &str = "Paused.";

pub(crate) fn user_pause(slot: &mut WebSlot) {
    slot.user_paused = true;
    slot.auto_paused = false;
    if slot.state == RunState::Failed {
        return;
    }
    slot.state = RunState::Paused;
    slot.message = Some(NOTE_PAUSED.to_owned());
    slot.instance.set_paused(true);
}

pub(crate) fn user_resume(slot: &mut WebSlot) {
    slot.user_paused = false;
    slot.auto_paused = false;
    if slot.state != RunState::Paused {
        return;
    }
    if !slot.instance.launched() {
        slot.state = RunState::Failed;
        return;
    }
    // A resume is a fresh load attempt: grant the probe a new window.
    slot.opened_at = Instant::now();
    slot.load_ok = false;
    slot.state = RunState::Playing;
    slot.message = Some(NOTE_PLAYING.to_owned());
    slot.instance.set_paused(false);
}

/// Apply the pause policy to one web slot.
///
/// `locked`/`suspended` pause unconditionally, even when the user turned
/// fullscreen pausing off, because the desktop cannot be seen at all then.
/// Linux passes `false` for both: it has no lock/suspend probe yet.
pub(crate) fn apply_policy(
    slot: &mut WebSlot,
    fullscreen: bool,
    daemon_fullscreen: bool,
    daemon_game: bool,
    locked: bool,
    suspended: bool,
) {
    let want = crate::policy::want_pause(
        daemon_fullscreen,
        daemon_game,
        &slot.config,
        fullscreen,
        locked,
        suspended,
    );
    let playing = slot.state == RunState::Playing;
    match crate::policy::context_step(slot.user_paused, slot.auto_paused, playing, want) {
        crate::policy::ContextStep::Hold => {}
        crate::policy::ContextStep::AutoPause => {
            slot.state = RunState::Paused;
            slot.auto_paused = true;
            slot.message = Some(NOTE_PAUSED.to_owned());
            slot.instance.set_paused(true);
        }
        crate::policy::ContextStep::AutoResume => {
            slot.auto_paused = false;
            if slot.state == RunState::Paused && slot.instance.launched() {
                slot.opened_at = Instant::now();
                slot.load_ok = false;
                slot.state = RunState::Playing;
                slot.message = Some(NOTE_PLAYING.to_owned());
                slot.instance.set_paused(false);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn an_image_source_is_not_a_web_wallpaper() {
        let source = WallpaperSource::Image {
            path: PathBuf::from("still.png"),
        };
        let found = web_project(&source).expect("image");
        assert!(found.is_none());
    }
}
