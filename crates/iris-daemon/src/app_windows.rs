//! Named-pipe IPC and the Win32 wallpaper tick.
//!
//! The current-thread runtime owns the pipe accepts, the replies, and the
//! 16 ms message pump. WASAPI runs on its own thread. Each slot drops its
//! wgpu surface and its mpv process before its HWND. Video plays in an
//! embedded mpv process that draws into the slot window itself.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use iris_backend_windows::{
    cursor_state, enable_dpi_awareness, enumerate_monitors, pump_messages, DesktopWindow,
    DisplayMonitor, Loopback, NamedPipeListener, PumpEvent,
};
use iris_core::ipc::IpcErrorBody;
use iris_core::{
    read_payload, write_bytes, FrameDecoder, IpcCall, IpcEndpoint, IpcRequest, IpcResponse,
    MonitorInfo, MonitorTarget, PlaylistStatus, RequestId, ResponseBody, RunState, ScaleMode,
    WallpaperConfig, WallpaperSource, WallpaperStatus, PROTOCOL_VERSION,
};
use iris_pkg::DecodedTexture;
use iris_render::{DrawParams, RenderContext, SceneDraw, WallpaperSurface};
use iris_scene::{AudioEngine, ScenePackage, SceneRuntime};
use iris_video::{FitMode, GifPlayer, PlaybackOptions, VideoPlayer};
use std::path::PathBuf;
use tokio::sync::{mpsc, oneshot};

use crate::error::Error;
use crate::load::{load_source, prepare_scene};
use crate::playlist::PlaylistState;

struct Slot {
    /// `None` for an mpv video: mpv paints into the window itself, so the
    /// slot needs no wgpu swapchain.
    surface: Option<WallpaperSurface>,
    index: u32,
    device_name: String,
    primary: bool,
    config: WallpaperConfig,
    asset: Asset,
    fit: iris_render::Fit,
    state: RunState,
    message: Option<String>,
    accent_hex: Option<String>,
    user_paused: bool,
    auto_paused: bool,
    elapsed: f32,
    last_present: Option<Instant>,
    dirty: bool,
    media_origin: Option<Instant>,
    /// Restart backoff after the mpv child died.
    video_retry: Option<VideoRetry>,
    /// Declared last so it drops after `surface` and after `asset` (the mpv
    /// process quits before the window it draws into goes away).
    window: DesktopWindow,
}

/// Bounded backoff for restarting a dead mpv child.
struct VideoRetry {
    attempts: u32,
    next: Instant,
}

/// Restart attempts before a video slot is marked failed.
const VIDEO_RESTART_ATTEMPTS: u32 = 5;
const VIDEO_RESTART_DELAY: Duration = Duration::from_secs(2);
const VIDEO_RESTART_MAX_DELAY: Duration = Duration::from_secs(30);

/// Exponential backoff, capped: 2 s, 4 s, 8 s, 16 s, then 30 s.
fn video_restart_delay(attempts: u32) -> Duration {
    let shift = attempts.saturating_sub(1).min(4);
    VIDEO_RESTART_DELAY
        .saturating_mul(1 << shift)
        .min(VIDEO_RESTART_MAX_DELAY)
}

struct MediaClock {
    origin: Instant,
    paused_at: Option<Instant>,
    paused_for: Duration,
    rate: f32,
}

impl MediaClock {
    fn new(rate: f32) -> Self {
        Self {
            origin: Instant::now(),
            paused_at: None,
            paused_for: Duration::ZERO,
            rate,
        }
    }

    fn pause(&mut self) {
        if self.paused_at.is_none() {
            self.paused_at = Some(Instant::now());
        }
    }

    fn resume(&mut self) {
        if let Some(at) = self.paused_at.take() {
            self.paused_for += at.elapsed();
        }
    }

    /// Fold the current pause span into `paused_for` and start a new one.
    /// Used after resume from suspend: the clock ran through sleep, so the
    /// slept time must not jump the media forward when playback restarts.
    fn rebase(&mut self) {
        self.resume();
        self.pause();
    }

    fn seconds(&self) -> f64 {
        let end = self.paused_at.unwrap_or_else(Instant::now);
        let elapsed = end
            .saturating_duration_since(self.origin)
            .saturating_sub(self.paused_for);
        elapsed.as_secs_f64() * f64::from(self.rate)
    }
}

struct GifAsset {
    player: Arc<GifPlayer>,
    clock: MediaClock,
    shown_index: usize,
}

struct SceneAsset {
    package: Arc<ScenePackage>,
    runtime: SceneRuntime,
}

enum Asset {
    Still(Arc<DecodedTexture>),
    Scene(SceneAsset),
    Video(VideoAsset),
    Gif(GifAsset),
}

struct VideoAsset {
    /// The embedded mpv process. Opened in `create_slot` once the wallpaper
    /// window exists, because mpv draws into that window's HWND.
    player: Option<VideoPlayer>,
    // Path and options stay so each monitor opens its own mpv process.
    path: PathBuf,
    options: PlaybackOptions,
    /// When the slot was paused, for the deep-sleep timer.
    paused_at: Option<Instant>,
    /// Where the picture stopped when deep sleep dropped mpv, so a resume
    /// continues from the same moment.
    resume_position: Option<f64>,
}

struct App {
    slots: HashMap<String, Slot>,
    gpu: Option<RenderContext>,
    monitors: Vec<DisplayMonitor>,
    broadcast: Option<WallpaperConfig>,
    running: bool,
    pointer: [f32; 2],
    telemetry: iris_telemetry::Hub,
    pause_on_fullscreen: bool,
    pause_on_game: bool,
    webs: HashMap<String, crate::loader::WebSlot>,
    web_broadcast: Option<WallpaperConfig>,
    /// The last wallpaper that was saved and must come back after a restart.
    restore: Option<PendingRestore>,
    /// Daemon-owned rotation list. The timer ticks here, so rotation keeps
    /// working when the manager window is closed.
    playlist: Option<PlaylistState>,
    /// Latest lock probe result, refreshed once a second.
    locked_now: bool,
    suspended_now: bool,
    lock_checked_at: Instant,
    /// Next time a missing broadcast slot may be recreated.
    missing_checked_at: Instant,
    /// Consecutive failed recreations. Backs the retry off so a monitor
    /// that keeps failing does not reload a 4K asset every second.
    missing_retries: u32,
    /// Last cursor sample read by the daemon itself (screen coords + buttons).
    mouse_last: Option<((i32, i32), [bool; 3])>,
    /// Last EcoQoS request, so the loop only calls Windows on a change.
    eco_qos: Option<bool>,
    /// WASAPI loopback capture, started only while a wallpaper uses audio.
    audio: Option<Loopback>,
}

/// A saved wallpaper that is tried again until the desktop can show it.
struct PendingRestore {
    config: WallpaperConfig,
    next: Instant,
    attempts: u32,
}

/// How often and how long the daemon retries the saved wallpaper at startup.
const RESTORE_INTERVAL: Duration = Duration::from_secs(1);
const RESTORE_ATTEMPTS: u32 = 60;
/// The lock probe opens the input desktop, so it runs once a second, not a frame.
/// An auto-paused video drops its mpv process after this long.
const DEEP_SLEEP_AFTER: Duration = Duration::from_secs(60);
const LOCK_PROBE_INTERVAL: Duration = Duration::from_millis(1000);

struct Pending {
    payload: Vec<u8>,
    reply: oneshot::Sender<(Vec<u8>, oneshot::Sender<()>)>,
}

pub(crate) fn serve(config: iris_core::DaemonConfig) -> Result<(), Error> {
    enable_dpi_awareness();
    let name = match config.endpoint {
        IpcEndpoint::NamedPipe { name } => name,
        IpcEndpoint::Unix { path } => {
            return Err(Error::Unsupported(format!(
                "unix socket is not supported: {}",
                path.display()
            )));
        }
    };
    let pause_on_fullscreen = config.pause_on_fullscreen;
    let pause_on_game = config.pause_on_game;
    let restore_wallpaper = config.restore_wallpaper;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_io()
        .enable_time()
        .build()
        .map_err(|err| Error::Io(err.to_string()))?;
    runtime.block_on(serve_async(
        name,
        pause_on_fullscreen,
        pause_on_game,
        restore_wallpaper,
    ))
}

async fn serve_async(
    name: String,
    pause_on_fullscreen: bool,
    pause_on_game: bool,
    restore_wallpaper: bool,
) -> Result<(), Error> {
    let message_window = match DesktopWindow::message_window() {
        Ok(window) => Some(window),
        Err(err) => {
            tracing::warn!("message window: {err}");
            None
        }
    };
    let monitors = match enumerate_monitors() {
        Ok(monitors) => monitors,
        Err(err) => {
            tracing::warn!("monitor enumeration: {err}");
            Vec::new()
        }
    };
    let mut listener = NamedPipeListener::bind(&name).map_err(|err| Error::Io(err.to_string()))?;
    let (inbound_tx, mut inbound_rx) = mpsc::channel::<Pending>(32);
    let mut clients = Vec::new();
    let mut app = App {
        slots: HashMap::new(),
        gpu: None,
        monitors,
        broadcast: None,
        running: true,
        pointer: [0.0, 0.0],
        telemetry: iris_telemetry::Hub::start(iris_telemetry::DEFAULT_INTERVAL),
        pause_on_fullscreen,
        pause_on_game,
        webs: HashMap::new(),
        web_broadcast: None,
        restore: None,
        playlist: None,
        locked_now: false,
        suspended_now: false,
        lock_checked_at: Instant::now(),
        missing_checked_at: Instant::now(),
        missing_retries: 0,
        mouse_last: None,
        eco_qos: None,
        audio: None,
    };
    app.sync_outputs();
    tracing::info!("listening on {name}");

    // At sign-in the desktop and Explorer may not exist yet, so a single apply
    // fails and the wallpaper would be lost. `restore_step` retries in `tick`.
    if restore_wallpaper {
        app.restore = load_active().map(|config| PendingRestore {
            config,
            next: Instant::now(),
            attempts: 0,
        });
    }

    // The frame timer is adaptive: see `App::frame_period`.
    let mut next_frame = tokio::time::Instant::now();

    loop {
        tokio::select! {
            biased;
            // The frame timer comes first: a stream of IPC calls must not keep
            // a playing wallpaper from presenting.
            _ = tokio::time::sleep_until(next_frame) => {
                app.tick();
                next_frame = tokio::time::Instant::now() + app.frame_period();
            }
            accepted = listener.accept() => {
                match accepted {
                    Ok(stream) => {
                        clients.retain(|handle: &tokio::task::JoinHandle<()>| !handle.is_finished());
                        let tx = inbound_tx.clone();
                        clients.push(tokio::spawn(async move {
                            client_task(stream, tx).await;
                        }));
                    }
                    Err(err) => {
                        // A failed accept must not turn the loop into a spin.
                        tracing::warn!("named pipe accept: {err}");
                        tokio::time::sleep(Duration::from_millis(50)).await;
                    }
                }
            }
            pending = inbound_rx.recv() => {
                let Some(pending) = pending else {
                    break;
                };
                let frame = app.handle_payload(&pending.payload);
                // A call can assign or replace a wallpaper. Paint it now, not
                // at the end of the idle period.
                next_frame = tokio::time::Instant::now();
                let shutdown = !app.running;
                let (done_tx, done_rx) = oneshot::channel();
                if pending.reply.send((frame, done_tx)).is_err() {
                    if shutdown {
                        break;
                    }
                    continue;
                }
                if shutdown {
                    // The reply is written by the client task; a client that
                    // stopped reading must not keep the daemon alive forever.
                    let _ = tokio::time::timeout(Duration::from_secs(3), done_rx).await;
                    break;
                }
            }
        }
    }

    drop(app);
    drop(message_window);
    for client in clients {
        client.abort();
    }
    Ok(())
}

async fn client_task(
    mut stream: tokio::net::windows::named_pipe::NamedPipeServer,
    inbound: mpsc::Sender<Pending>,
) {
    let mut decoder = FrameDecoder::new();
    loop {
        let payload = match read_payload(&mut stream, &mut decoder).await {
            Ok(payload) => payload,
            Err(_) => break,
        };
        let (reply_tx, reply_rx) = oneshot::channel();
        if inbound
            .send(Pending {
                payload,
                reply: reply_tx,
            })
            .await
            .is_err()
        {
            break;
        }
        let Ok((frame, done_tx)) = reply_rx.await else {
            break;
        };
        if !frame.is_empty() {
            let _ = write_bytes(&mut stream, &frame).await;
        }
        let _ = done_tx.send(());
    }
}

impl App {
    /// Delay before the next frame.
    ///
    /// A playing scene or web wallpaper needs 16 ms. A still image is drawn
    /// once, and a slot that still needs its first frame waits for nothing.
    /// A video is driven by mpv's own render loop, so the daemon stays on
    /// the idle period while a video plays. Otherwise the loop polls twice a
    /// second, which is enough to notice a display change or an Explorer
    /// restart without waking the CPU 60 times a second.
    fn frame_period(&self) -> Duration {
        let on_battery = self.telemetry.snapshot().on_battery;
        let mut animating = false;
        let mut cap: Option<u32> = None;
        let mut dirty_wait: Option<Duration> = None;
        for slot in self.slots.values() {
            // Video is drawn by mpv on its own frame clock, so only scenes
            // and GIFs need the daemon to wake for each frame. A battery
            // static slot already painted its one frame and stays idle.
            let animated = matches!(slot.asset, Asset::Scene(_) | Asset::Gif(_));
            if animates(
                animated,
                slot.state,
                slot.config.battery_static,
                on_battery,
                slot.dirty,
            ) {
                animating = true;
                cap = crate::policy::min_cap(
                    cap,
                    crate::policy::effective_fps(&slot.config, on_battery),
                );
            }
            if needs_frame(slot.dirty, slot.state, slot.surface.is_some()) {
                let slot_cap = crate::policy::effective_fps(&slot.config, on_battery);
                let wait =
                    crate::policy::cap_wait(slot.last_present, slot_cap).unwrap_or(Duration::ZERO);
                dirty_wait = Some(dirty_wait.map_or(wait, |current| current.min(wait)));
            }
        }
        if self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing)
        {
            animating = true;
        }
        if animating {
            // Wake as often as the strictest cap allows: a 30 fps cap means
            // 33 ms, not the old fixed 16 ms.
            crate::policy::frame_period(cap)
        } else if let Some(wait) = dirty_wait {
            wait
        } else {
            // Idle: wake twice a second is enough to notice a display
            // change or an Explorer restart (both also arrive as window
            // messages), and keeps an empty daemon near zero CPU.
            Duration::from_secs(2)
        }
    }

    /// Monitor rectangles for the telemetry sampler. Called whenever the
    /// monitor list changes so coverage is judged per output.
    fn sync_outputs(&self) {
        self.telemetry.set_outputs(
            self.monitors
                .iter()
                .map(|monitor| iris_telemetry::PixelRect {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px as i32,
                    height: monitor.height_px as i32,
                })
                .collect(),
        );
    }

    /// Coverage of one named output. Unknown output: global fallback.
    fn output_covered(&self, device_name: &str, locked: bool) -> bool {
        if locked {
            return true;
        }
        let rect = self
            .monitors
            .iter()
            .find(|monitor| monitor.device_name == device_name)
            .map(|monitor| iris_telemetry::PixelRect {
                x: monitor.x,
                y: monitor.y,
                width: monitor.width_px as i32,
                height: monitor.height_px as i32,
            });
        match rect {
            Some(rect) => self.telemetry.is_output_covered(rect),
            None => self.telemetry.is_fullscreen_app_active(),
        }
    }

    /// Read the system cursor (only when some live slot opted in).
    /// Cheap: one GetCursorPos + 3 key-state reads, and only on tick time.
    fn poll_mouse(&mut self) {
        let wanted = self
            .slots
            .values()
            .any(|s| s.state == RunState::Playing && s.config.react_to_mouse)
            || self
                .webs
                .values()
                .any(|s| s.state == RunState::Playing && s.config.react_to_mouse);
        if !wanted {
            return;
        }
        if let Some(state) = cursor_state() {
            self.mouse_last = Some(state);
        }
    }

    /// Pointer in one monitor's local pixels, from the last cursor sample.
    /// `None` output uses the manager-supplied pointer.
    fn mouse_pointer_for(&self, device: Option<&str>) -> Option<[f32; 2]> {
        let ((cx, cy), _) = self.mouse_last?;
        let monitor = match device {
            None => self
                .monitors
                .iter()
                .find(|m| m.primary)
                .or_else(|| self.monitors.first())?,
            Some(name) => self.monitors.iter().find(|m| m.device_name == name)?,
        };
        // web slots don't use this; gpu slots check react flag in present caller
        Some([(cx - monitor.x) as f32, (cy - monitor.y) as f32])
    }

    fn mouse_buttons_mask(&self) -> u16 {
        match self.mouse_last {
            Some((_, [l, r, m])) => (l as u16) | ((r as u16) << 1) | ((m as u16) << 2),
            None => 0,
        }
    }

    fn tick(&mut self) {
        self.audio_step();
        self.playlist_step();
        self.restore_step();
        self.missing_slot_step();
        self.deep_sleep_step();
        self.video_supervision_step();
        self.eco_qos_step();
        match pump_messages() {
            PumpEvent::DisplayChange => self.hotplug(),
            PumpEvent::ExplorerRestart => self.reattach_desktop(),
            PumpEvent::PowerSuspend => {
                self.suspended_now = true;
                tracing::info!("machine suspending; wallpaper paused");
            }
            PumpEvent::PowerResume => {
                self.suspended_now = false;
                tracing::info!("machine resumed; wallpaper policy re-evaluated");
                // Clocks kept running through sleep. Restart the media
                // origin so a resumed video continues where it stopped
                // instead of jumping by the slept duration.
                self.rebase_clocks();
            }
            PumpEvent::None => {}
        }
        // Nothing is assigned: keep the message pump alive and do no frame work.
        if self.slots.is_empty() && self.webs.is_empty() {
            return;
        }
        self.apply_context();
        self.poll_mouse();
        let pointer = self.mouse_pointer_for(None).unwrap_or(self.pointer);
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        // Precompute per-monitor pointers (borrow rules: no &self while
        // slots are mutably borrowed). Only slots that opted in react.
        let per_slot: HashMap<String, [f32; 2]> = self
            .slots
            .iter()
            .filter(|(_, s)| s.config.react_to_mouse)
            .filter_map(|(name, _)| {
                self.mouse_pointer_for(Some(name))
                    .map(|p| (name.clone(), p))
            })
            .collect();
        for slot in self.slots.values_mut() {
            let p = if slot.config.react_to_mouse {
                per_slot.get(&slot.device_name).copied().unwrap_or(pointer)
            } else {
                pointer
            };
            present(slot, p, on_battery, telemetry);
        }
        self.pump_webs();
    }

    fn reattach_desktop(&mut self) {
        let positions: HashMap<String, &DisplayMonitor> = self
            .monitors
            .iter()
            .map(|monitor| (monitor.device_name.clone(), monitor))
            .collect();
        for slot in self.slots.values_mut() {
            if let Err(err) = slot.window.attach_desktop() {
                tracing::warn!("reattach {}: {err}", slot.device_name);
            }
            if let Some(monitor) = positions.get(&slot.device_name) {
                let _ =
                    slot.window
                        .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px);
            }
            slot.dirty = true;
        }
        for slot in self.webs.values_mut() {
            slot.instance.reattach();
            if let Some(monitor) = positions.get(&slot.connector) {
                slot.instance.place(iris_web::Bounds {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px,
                    height: monitor.height_px,
                });
            }
        }
    }

    /// Drop the mpv process of a slot that was auto-paused for a while.
    ///
    /// A paused mpv keeps its decoder, its hardware surface pool and about
    /// 900 MB committed at 4K. When a fullscreen window or the lock screen
    /// covers the output nobody sees the wallpaper, so after a minute the
    /// process is dropped and the position is remembered for the resume. A
    /// user pause keeps the frame on screen and is left alone.
    fn deep_sleep_step(&mut self) {
        for slot in self.slots.values_mut() {
            if slot.state != RunState::Paused || !slot.auto_paused {
                continue;
            }
            let Asset::Video(video) = &mut slot.asset else {
                continue;
            };
            let Some(player) = &video.player else {
                continue;
            };
            let paused_for = video.paused_at.map(|at| at.elapsed()).unwrap_or_default();
            if paused_for < DEEP_SLEEP_AFTER {
                continue;
            }
            video.resume_position = player.position();
            tracing::info!(
                "video deep sleep on {} after {} s auto-paused",
                slot.device_name,
                paused_for.as_secs()
            );
            video.player = None;
        }
    }

    /// Restart an mpv child that died while its slot still owns the output.
    ///
    /// mpv can crash on a broken file or a GPU reset, and an audio restart
    /// can fail to open the player again. Without this the video slot would
    /// stay black forever: nothing else notices the missing child.
    fn video_supervision_step(&mut self) {
        let now = Instant::now();
        for slot in self.slots.values_mut() {
            // A slot already marked failed waits for the user to apply again.
            if slot.state == RunState::Failed {
                continue;
            }
            // An auto-paused slot does not need a live player. Deep sleep
            // drops it after a minute; a dead one stays gone until resume
            // restarts it from the remembered position.
            if slot.auto_paused && slot.state == RunState::Paused {
                if let Asset::Video(video) = &mut slot.asset {
                    if video
                        .player
                        .as_ref()
                        .is_some_and(|player| !player.is_alive())
                    {
                        video.player = None;
                    }
                }
                continue;
            }
            let Asset::Video(video) = &slot.asset else {
                continue;
            };
            if let Some(player) = &video.player {
                if player.is_alive() {
                    slot.video_retry = None;
                    continue;
                }
            }
            if slot
                .video_retry
                .as_ref()
                .is_some_and(|retry| now < retry.next)
            {
                continue;
            }
            let attempts = slot.video_retry.as_ref().map_or(0, |retry| retry.attempts) + 1;
            if attempts > VIDEO_RESTART_ATTEMPTS {
                slot.state = RunState::Failed;
                slot.message = Some("mpv stopped and could not be restarted".to_owned());
                slot.video_retry = None;
                continue;
            }
            let paused = slot.state != RunState::Playing;
            let mut resume = None;
            if let Asset::Video(video) = &mut slot.asset {
                video.player = None;
                resume = video.resume_position.take();
            }
            match start_video(&mut slot.asset, &slot.window, slot.config.scale) {
                Ok(()) => {
                    if let (Asset::Video(video), Some(seconds)) = (&slot.asset, resume) {
                        if let Some(player) = &video.player {
                            player.seek(seconds);
                        }
                    }
                    if paused {
                        if let Asset::Video(video) = &slot.asset {
                            if let Some(player) = &video.player {
                                player.set_paused(true);
                            }
                        }
                    }
                    slot.video_retry = None;
                    tracing::info!("restarted mpv on {}", slot.device_name);
                }
                Err(err) => {
                    tracing::warn!("restart mpv on {}: {err}", slot.device_name);
                    slot.video_retry = Some(VideoRetry {
                        attempts,
                        next: now + video_restart_delay(attempts),
                    });
                }
            }
        }
    }

    /// Apply the saved wallpaper again until it works or the retries run out.
    fn restore_step(&mut self) {
        let Some(pending) = self.restore.as_ref() else {
            return;
        };
        if Instant::now() < pending.next {
            return;
        }
        let config = pending.config.clone();
        let attempts = pending.attempts + 1;
        match self.apply(config) {
            Ok(_) => {
                tracing::info!("restored the saved wallpaper");
                self.restore = None;
            }
            Err(err) => {
                if attempts >= RESTORE_ATTEMPTS {
                    tracing::warn!("restore wallpaper gave up: {err}");
                    self.restore = None;
                } else {
                    tracing::debug!("restore wallpaper retry {attempts}/{RESTORE_ATTEMPTS}: {err}");
                    if let Some(pending) = self.restore.as_mut() {
                        pending.attempts = attempts;
                        pending.next = Instant::now() + RESTORE_INTERVAL;
                    }
                }
            }
        }
    }

    /// Ask Windows for EcoQoS while nothing plays, and take it back while a
    /// wallpaper needs the CPU. The state only changes on a transition.
    fn eco_qos_step(&mut self) {
        let playing = self
            .slots
            .values()
            .any(|slot| slot.state == RunState::Playing)
            || self
                .webs
                .values()
                .any(|slot| slot.state == RunState::Playing);
        let want = !playing;
        if self.eco_qos == Some(want) {
            return;
        }
        self.eco_qos = Some(want);
        #[cfg(windows)]
        {
            let _ = iris_backend_windows::set_eco_qos(want);
        }
    }

    /// Recreate a broadcast slot that vanished mid-session.
    ///
    /// A game that changes the display mode can make `hotplug` drop a slot
    /// for a monitor that is only missing for a moment, or make the first
    /// recreate fail. Without this step nothing ever brings it back. The
    /// check runs at most once a second and only when a broadcast config
    /// exists, so an idle daemon does no extra work.
    fn missing_slot_step(&mut self) {
        if self.broadcast.is_none() && self.web_broadcast.is_none() {
            self.missing_retries = 0;
            return;
        }
        let now = Instant::now();
        if now < self.missing_checked_at {
            return;
        }
        if !self.has_bare_monitor() {
            self.missing_retries = 0;
            return;
        }
        tracing::info!("missing wallpaper slot; recreating it");
        self.hotplug();
        if self.has_bare_monitor() {
            self.missing_retries = self.missing_retries.saturating_add(1);
        } else {
            self.missing_retries = 0;
        }
        // 1 s, 2 s, 4 s ... capped at 32 s between attempts.
        let delay = 1u64 << self.missing_retries.min(5);
        self.missing_checked_at = Instant::now() + Duration::from_secs(delay);
    }

    /// True when a live monitor has no slot of either kind.
    fn has_bare_monitor(&self) -> bool {
        self.monitors.iter().any(|monitor| {
            !self.slots.contains_key(&monitor.device_name)
                && !self.webs.contains_key(&monitor.device_name)
        })
    }

    /// True while Windows shows the lock screen. Refreshed once a second.
    fn locked(&mut self) -> bool {
        let now = Instant::now();
        if now.duration_since(self.lock_checked_at) >= LOCK_PROBE_INTERVAL {
            self.lock_checked_at = now;
            self.locked_now = iris_backend_windows::session_locked();
        }
        self.locked_now
    }

    /// Start loopback capture and the FFT thread only while a playing
    /// wallpaper needs audio, and stop both when none does.
    fn audio_step(&mut self) {
        let wanted = self.slots.values().any(|slot| {
            slot.state == RunState::Playing
                && slot.config.audio_reactive
                && matches!(&slot.asset, Asset::Scene(_))
        }) || self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing && slot.config.audio_reactive);
        if wanted && self.audio.is_none() {
            let engine = AudioEngine::shared();
            engine.set_active(true);
            self.audio = Some(Loopback::start(move |samples, rate| {
                engine.push_loopback(samples, rate)
            }));
        } else if !wanted && self.audio.is_some() {
            self.audio = None;
            iris_scene::set_audio_active(false);
        }
    }

    fn apply_context(&mut self) {
        // A locked screen or a suspended machine is not visible, so every
        // wallpaper sleeps unconditionally. A fullscreen or fully occluded
        // window only pauses the output it actually covers.
        let locked = self.locked();
        let suspended = self.suspended_now;
        let daemon_fullscreen = self.pause_on_fullscreen;
        let daemon_game = self.pause_on_game;
        let names: Vec<String> = self.slots.keys().cloned().collect();
        for name in names {
            let covered = self.output_covered(&name, locked);
            let Some(slot) = self.slots.get_mut(&name) else {
                continue;
            };
            let want = crate::policy::want_pause(
                daemon_fullscreen,
                daemon_game,
                &slot.config,
                covered,
                locked,
                suspended,
            );
            let playing = slot.state == RunState::Playing;
            match crate::policy::context_step(slot.user_paused, slot.auto_paused, playing, want) {
                crate::policy::ContextStep::Hold => {}
                crate::policy::ContextStep::AutoPause => {
                    slot.state = RunState::Paused;
                    slot.auto_paused = true;
                    pause_media(&mut slot.asset);
                }
                crate::policy::ContextStep::AutoResume => {
                    slot.auto_paused = false;
                    if slot.state == RunState::Paused {
                        slot.state = RunState::Playing;
                        slot.last_present = None;
                        slot.media_origin = None;
                        slot.dirty = true;
                        resume_media(slot);
                    }
                }
            }
        }
        self.sync_webs();
    }

    fn sync_webs(&mut self) {
        let locked = self.locked();
        let suspended = self.suspended_now;
        let daemon_fullscreen = self.pause_on_fullscreen;
        let daemon_game = self.pause_on_game;
        let names: Vec<String> = self.webs.keys().cloned().collect();
        for name in names {
            let covered = self.output_covered(&name, locked);
            if let Some(slot) = self.webs.get_mut(&name) {
                crate::loader::apply_policy(
                    slot,
                    covered,
                    daemon_fullscreen,
                    daemon_game,
                    locked,
                    suspended,
                );
            }
        }
    }

    /// Restart every media clock after resume. Slots were auto-paused while
    /// suspended; rebasing keeps the paused point after the sleep span.
    fn rebase_clocks(&mut self) {
        for slot in self.slots.values_mut() {
            if let Asset::Gif(gif) = &mut slot.asset {
                gif.clock.rebase();
            }
            slot.media_origin = None;
            slot.last_present = None;
        }
    }

    fn playlist_status(&self) -> PlaylistStatus {
        self.playlist
            .as_ref()
            .map(|s| s.status(Instant::now()))
            .unwrap_or_else(PlaylistStatus::empty)
    }

    fn set_playlist(
        &mut self,
        items: Vec<WallpaperConfig>,
        interval_secs: u64,
        shuffle: bool,
        enabled: bool,
    ) -> Result<ResponseBody, Error> {
        let previous = self.playlist.as_ref().and_then(|state| state.current);
        self.playlist = Some(PlaylistState::new(
            items,
            interval_secs,
            shuffle,
            enabled,
            previous,
            Instant::now(),
        ));
        Ok(ResponseBody::Playlist(self.playlist_status()))
    }

    fn advance_playlist(&mut self) -> Result<ResponseBody, Error> {
        let Some(state) = self.playlist.as_mut() else {
            return Ok(ResponseBody::Playlist(PlaylistStatus::empty()));
        };
        let Some(config) = state.advance(Instant::now(), playlist_random_pick) else {
            return Ok(ResponseBody::Playlist(self.playlist_status()));
        };
        if let Err(err) = self.apply(config) {
            tracing::warn!("playlist advance: {err}");
        }
        Ok(ResponseBody::Playlist(self.playlist_status()))
    }

    fn playlist_step(&mut self) {
        if self
            .playlist
            .as_ref()
            .is_some_and(|s| s.due(Instant::now()))
        {
            if let Err(err) = self.advance_playlist() {
                tracing::warn!("playlist timer: {err}");
            }
        }
    }

    fn pump_webs(&mut self) {
        iris_web::pump();
        let playing = self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing);
        if !playing {
            return;
        }
        let pending: Vec<String> = self
            .webs
            .iter()
            .filter(|(_, s)| s.state == RunState::Playing && !s.load_ok)
            .map(|(name, _)| name.clone())
            .collect();
        for name in pending {
            if let Some(slot) = self.webs.get_mut(&name) {
                let finished = slot.instance.entry_finished();
                let blocked = slot.instance.entry_blocked();
                crate::loader::probe_entry(slot, finished, blocked);
            }
        }
        let playing = self
            .webs
            .values()
            .any(|slot| slot.state == RunState::Playing);
        if !playing {
            return;
        }
        let audio = iris_scene::snapshot_current();
        let telemetry = self.telemetry.snapshot();
        let mask = self.mouse_buttons_mask();
        // local pointer per web slot
        let locals: HashMap<String, [f32; 2]> = self
            .webs
            .iter()
            .filter(|(_, s)| s.config.react_to_mouse)
            .filter_map(|(name, _)| {
                self.mouse_pointer_for(Some(name))
                    .map(|p| (name.clone(), p))
            })
            .collect();
        for slot in self.webs.values_mut() {
            if slot.config.react_to_mouse {
                if let Some([x, y]) = locals.get(&slot.connector) {
                    slot.instance.push_pointer_state(*x, *y, mask);
                }
            }
            crate::loader::drive(slot, &audio, &telemetry);
        }
    }

    fn hotplug(&mut self) {
        let monitors = match enumerate_monitors() {
            Ok(monitors) => monitors,
            Err(err) => {
                tracing::warn!("hotplug enumeration: {err}");
                return;
            }
        };
        // An empty list during a mode change is a momentary state, not a
        // removed display. Keeping the slots avoids losing the wallpaper
        // for good when the second display-change event never arrives.
        if monitors.is_empty() && (!self.slots.is_empty() || !self.webs.is_empty()) {
            tracing::info!("hotplug: monitor list empty during a display change; keeping slots");
            return;
        }
        let live: Vec<String> = monitors
            .iter()
            .map(|monitor| monitor.device_name.clone())
            .collect();
        let stale: Vec<String> = self
            .slots
            .keys()
            .filter(|name| !live.iter().any(|live_name| live_name == *name))
            .cloned()
            .collect();
        for name in stale {
            self.slots.remove(&name);
        }
        let stale_web: Vec<String> = self
            .webs
            .keys()
            .filter(|name| !live.iter().any(|live_name| live_name == *name))
            .cloned()
            .collect();
        for name in stale_web {
            self.webs.remove(&name);
        }
        for monitor in &monitors {
            if let Some(slot) = self.webs.get_mut(&monitor.device_name) {
                slot.index = monitor.index;
                slot.primary = monitor.primary;
                slot.instance.place(iris_web::Bounds {
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width_px,
                    height: monitor.height_px,
                });
            }
        }
        for monitor in &monitors {
            if let Some(slot) = self.slots.get_mut(&monitor.device_name) {
                slot.index = monitor.index;
                slot.primary = monitor.primary;
                if let Err(err) =
                    slot.window
                        .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px)
                {
                    tracing::warn!("resize {}: {err}", monitor.device_name);
                }
                let Some(surface) = slot.surface.as_mut() else {
                    // mpv follows its parent window size by itself.
                    continue;
                };
                let (rw, rh) = render_size(&slot.config, monitor);
                if let Err(err) = surface.resize(rw, rh) {
                    slot.state = RunState::Failed;
                    slot.message = Some(err.to_string());
                } else {
                    slot.dirty = true;
                }
            }
        }
        self.monitors = monitors;
        self.sync_outputs();
        if let Some(config) = self.web_broadcast.clone() {
            self.hotplug_web(&config);
            return;
        }
        let Some(config) = self.broadcast.clone() else {
            return;
        };
        let fit = map_fit(config.scale);
        // Decode at the largest target size, not the file size: a 4K clip on
        // a 1080p screen then never allocates 4K frames.
        let decode_size = resolve(&self.monitors, &config.target)
            .ok()
            .and_then(|targets| {
                targets
                    .iter()
                    .map(|monitor| render_size(&config, monitor))
                    .max_by_key(|(width, height)| u64::from(*width) * u64::from(*height))
            });
        let asset = match load_asset(&config, decode_size) {
            Ok(asset) => asset,
            Err(err) => {
                // The saved wallpaper may be a VP9/AV1 file that was
                // playing through WebView2; reload it the same way.
                match crate::loader::video_fallback_project(&config) {
                    Ok(Some(_project)) => {
                        tracing::info!(
                            "hotplug reload: native decode failed ({err}); via WebView2"
                        );
                        self.web_broadcast = Some(config.clone());
                        self.broadcast = None;
                        self.hotplug_web(&config);
                        return;
                    }
                    _ => {
                        tracing::warn!("hotplug reload: {err}");
                        return;
                    }
                }
            }
        };
        let fresh: Vec<DisplayMonitor> = self
            .monitors
            .iter()
            .filter(|monitor| {
                !self.slots.contains_key(&monitor.device_name)
                    && !self.webs.contains_key(&monitor.device_name)
            })
            .cloned()
            .collect();
        for monitor in fresh {
            let one = clone_asset(&asset);
            if let Err(err) = self.create_slot(&monitor, &config, one, fit) {
                tracing::warn!("hotplug {}: {err}", monitor.device_name);
            }
        }
    }

    fn handle_payload(&mut self, payload: &[u8]) -> Vec<u8> {
        let request = match IpcRequest::from_payload(payload) {
            Ok(request) => request,
            Err(err) => return frame_core(RequestId::Null, &err),
        };
        let request_id = request.id.clone();
        let call = match request.decode_call() {
            Ok(call) => call,
            Err(err) => return frame_core(request_id, &err),
        };
        match self.dispatch(call) {
            Ok(body) => frame_ok(request_id, body),
            Err(err) => frame_err(request_id, err.to_ipc()),
        }
    }

    fn dispatch(&mut self, call: IpcCall) -> Result<ResponseBody, Error> {
        match call {
            IpcCall::Ping => Ok(ResponseBody::Pong {
                protocol: PROTOCOL_VERSION,
                exe: std::env::current_exe()
                    .map(|path| path.display().to_string())
                    .unwrap_or_default(),
            }),
            IpcCall::Shutdown => {
                // Process stop only. The supervisor sends this before it
                // spawns the current daemon, so the saved wallpaper and
                // the original picture must survive. The new daemon
                // restores both.
                self.running = false;
                self.broadcast = None;
                self.web_broadcast = None;
                self.slots.clear();
                self.webs.clear();
                self.gpu = None;
                Ok(ResponseBody::Ack)
            }
            IpcCall::GetStatus => Ok(self.status()),
            IpcCall::ListMonitors => self.list_monitors(),
            IpcCall::ApplyWallpaper { config } => self.apply(config),
            IpcCall::ClearWallpaper { target } => self.clear(&target),
            IpcCall::Pause { target } => self.set_paused(target, true),
            IpcCall::Resume { target } => self.set_paused(target, false),
            IpcCall::SetPointer { x, y } => self.set_pointer(x, y),
            IpcCall::SetAudio {
                target,
                muted,
                volume,
            } => self.set_audio(target.as_ref(), muted, volume),
            IpcCall::GetTelemetry => Ok(ResponseBody::Telemetry(crate::policy::report(
                &self.telemetry,
            ))),
            IpcCall::SetPlaylist {
                items,
                interval_secs,
                shuffle,
                enabled,
            } => self.set_playlist(items, interval_secs, shuffle, enabled),
            IpcCall::AdvancePlaylist => self.advance_playlist(),
            IpcCall::GetPlaylist => Ok(ResponseBody::Playlist(self.playlist_status())),
            _ => Err(Error::Unsupported("unsupported ipc call".to_owned())),
        }
    }

    fn list_monitors(&mut self) -> Result<ResponseBody, Error> {
        self.monitors = enumerate_monitors()?;
        self.sync_outputs();
        let monitors = self
            .monitors
            .iter()
            .map(|monitor| MonitorInfo {
                index: monitor.index,
                connector: monitor.device_name.clone(),
                name: monitor.device_name.clone(),
                width_px: monitor.width_px,
                height_px: monitor.height_px,
                scale: monitor.scale,
                primary: monitor.primary,
                refresh_millihz: monitor.refresh_millihz,
            })
            .collect();
        Ok(ResponseBody::Monitors { monitors })
    }

    fn status(&self) -> ResponseBody {
        let mut rows: Vec<(u32, WallpaperStatus)> = self
            .slots
            .values()
            .map(|slot| {
                (
                    slot.index,
                    WallpaperStatus {
                        id: slot.config.id.clone(),
                        target: MonitorTarget::Connector {
                            name: slot.device_name.clone(),
                        },
                        state: slot.state,
                        message: slot.message.clone(),
                        accent_hex: slot.accent_hex.clone(),
                    },
                )
            })
            .collect();
        for slot in self.webs.values() {
            rows.push((
                slot.index,
                WallpaperStatus {
                    id: slot.config.id.clone(),
                    target: MonitorTarget::Connector {
                        name: slot.connector.clone(),
                    },
                    state: slot.state,
                    message: slot.message.clone(),
                    accent_hex: None,
                },
            ));
        }
        rows.sort_by_key(|(index, _)| *index);
        ResponseBody::Status {
            running: self.running,
            wallpapers: rows.into_iter().map(|(_, row)| row).collect(),
        }
    }

    fn apply(&mut self, config: WallpaperConfig) -> Result<ResponseBody, Error> {
        // First apply of a session: save the Windows desktop picture that is
        // about to be covered, so Stop and uninstall can put it back.
        remember_original_wallpaper();
        if let Some(project) = crate::loader::web_project(&config.source)? {
            let result = self.apply_web(config.clone(), project)?;
            if let Err(err) = save_active(&config) {
                tracing::warn!("save wallpaper: {err}");
            }
            return Ok(result);
        }
        let fit = map_fit(config.scale);
        // Decode at the largest target size, not the file size: a 4K clip on
        // a 1080p screen then never allocates 4K frames.
        let decode_size = resolve(&self.monitors, &config.target)
            .ok()
            .and_then(|targets| {
                targets
                    .iter()
                    .map(|monitor| render_size(&config, monitor))
                    .max_by_key(|(width, height)| u64::from(*width) * u64::from(*height))
            });
        let asset = match load_asset(&config, decode_size) {
            Ok(a) => a,
            Err(err) => {
                // VP9/AV1 (and other containers Media Foundation cannot open)
                // fall back to WebView2 playing the file in a generated page.
                match crate::loader::video_fallback_project(&config) {
                    Ok(Some(project)) => {
                        tracing::info!("native decode failed ({err}); playing via WebView2");
                        match self.apply_web(config.clone(), project) {
                            Ok(ok) => {
                                if let Err(e) = save_active(&config) {
                                    tracing::warn!("save wallpaper: {e}");
                                }
                                return Ok(ok);
                            }
                            Err(web_err) => {
                                return Err(crate::loader::codec_error(&err, &web_err));
                            }
                        }
                    }
                    _ => return Err(err),
                }
            }
        };
        if matches!(config.target, MonitorTarget::All) {
            self.web_broadcast = None;
            self.webs.clear();
            self.broadcast = Some(config.clone());
        }
        let targets = resolve(&self.monitors, &config.target)?;
        let mut failure = None;
        for monitor in targets {
            let one = clone_asset(&asset);
            let result = if self.slots.contains_key(&monitor.device_name) {
                self.replace_slot(&monitor, &config, one, fit)
            } else {
                self.create_slot(&monitor, &config, one, fit)
            };
            if let Err(err) = result {
                tracing::warn!("apply {}: {err}", monitor.device_name);
                if failure.is_none() {
                    failure = Some(err);
                }
            }
        }
        match failure {
            Some(err) => Err(err),
            None => {
                if let Err(err) = save_active(&config) {
                    tracing::warn!("save wallpaper: {err}");
                }
                Ok(ResponseBody::Ack)
            }
        }
    }

    fn apply_web(
        &mut self,
        config: WallpaperConfig,
        project: iris_web::WebProject,
    ) -> Result<ResponseBody, Error> {
        let monitors = self.web_monitors(&config.target)?;
        if matches!(config.target, MonitorTarget::All) {
            self.broadcast = None;
            self.web_broadcast = Some(config.clone());
            self.slots.clear();
            self.gpu = None;
            self.webs.clear();
        }
        let mut failure = None;
        for monitor in monitors {
            if let Err(err) = self.apply_web_one(&monitor, &config, &project) {
                tracing::warn!("web apply {}: {err}", monitor.device_name);
                if failure.is_none() {
                    failure = Some(err);
                }
            }
        }
        match failure {
            Some(err) => Err(err),
            None => Ok(ResponseBody::Ack),
        }
    }

    fn apply_web_one(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        project: &iris_web::WebProject,
    ) -> Result<(), Error> {
        self.slots.remove(&monitor.device_name);
        if self.slots.is_empty() {
            self.gpu = None;
        }
        self.webs.remove(&monitor.device_name);
        let instance = iris_web::WebWallpaperInstance::open(
            project.clone(),
            iris_web::Bounds {
                x: monitor.x,
                y: monitor.y,
                width: monitor.width_px.max(1),
                height: monitor.height_px.max(1),
            },
            true,
        );
        let launched = instance.launched();
        let message = instance.warning().map(str::to_owned);
        if let Some(message) = &message {
            tracing::warn!("web wallpaper on {}: {message}", monitor.device_name);
        }
        let state = if launched {
            RunState::Playing
        } else {
            RunState::Failed
        };
        self.webs.insert(
            monitor.device_name.clone(),
            crate::loader::WebSlot {
                index: monitor.index,
                connector: monitor.device_name.clone(),
                primary: monitor.primary,
                config: config.clone(),
                state,
                message: message.clone(),
                user_paused: false,
                auto_paused: false,
                opened_at: std::time::Instant::now(),
                load_ok: false,
                instance,
            },
        );
        if launched {
            Ok(())
        } else {
            Err(Error::Load(
                message.unwrap_or_else(|| "webview failed to start".to_owned()),
            ))
        }
    }

    fn web_monitors(&self, target: &MonitorTarget) -> Result<Vec<DisplayMonitor>, Error> {
        if self.monitors.is_empty() {
            tracing::warn!("no monitors; opening the web wallpaper on a virtual display");
            return virtual_display(target);
        }
        resolve(&self.monitors, target)
    }

    fn hotplug_web(&mut self, config: &WallpaperConfig) {
        let project = match crate::loader::web_project_or_fallback(config) {
            Ok(Some(project)) => project,
            Ok(None) => {
                tracing::warn!("hotplug web source is no longer a web wallpaper");
                return;
            }
            Err(err) => {
                tracing::warn!("hotplug web: {err}");
                return;
            }
        };
        let fresh: Vec<DisplayMonitor> = self
            .monitors
            .iter()
            .filter(|monitor| {
                !self.slots.contains_key(&monitor.device_name)
                    && !self.webs.contains_key(&monitor.device_name)
            })
            .cloned()
            .collect();
        for monitor in fresh {
            if let Err(err) = self.apply_web_one(&monitor, config, &project) {
                tracing::warn!("hotplug {}: {err}", monitor.device_name);
            }
        }
    }

    fn set_pointer(&mut self, x: f32, y: f32) -> Result<ResponseBody, Error> {
        self.pointer = [x, y];
        for slot in self.webs.values_mut() {
            if slot.state == RunState::Playing {
                slot.instance.push_pointer(x, y);
            }
        }
        Ok(ResponseBody::Ack)
    }

    fn create_slot(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        asset: Asset,
        fit: iris_render::Fit,
    ) -> Result<(), Error> {
        self.webs.remove(&monitor.device_name);
        let window =
            DesktopWindow::open(monitor.x, monitor.y, monitor.width_px, monitor.height_px)?;
        window.attach_desktop()?;
        if matches!(asset, Asset::Video(_)) {
            let mut asset = asset;
            if let Err(err) = start_video(&mut asset, &window, config.scale) {
                drop(window);
                return Err(err);
            }
            let slot = Slot {
                surface: None,
                index: monitor.index,
                device_name: monitor.device_name.clone(),
                primary: monitor.primary,
                config: config.clone(),
                asset,
                fit,
                state: RunState::Playing,
                message: None,
                accent_hex: None,
                user_paused: false,
                auto_paused: false,
                elapsed: 0.0,
                last_present: None,
                dirty: false,
                media_origin: None,
                video_retry: None,
                window,
            };
            self.slots.insert(monitor.device_name.clone(), slot);
            return Ok(());
        }
        let native = window.handle();
        let (width, height) = render_size(config, monitor);
        let opened = if let Some(gpu) = &self.gpu {
            match gpu.attach(native, width, height) {
                Ok(surface) => Ok((None, surface)),
                Err(err) => Err(err),
            }
        } else {
            match RenderContext::open_preferring(native, width, height, render_gpu_of(config)) {
                Ok((context, surface)) => Ok((Some(context), surface)),
                Err(err) => Err(err),
            }
        };
        let (context, mut surface) = match opened {
            Ok(pair) => pair,
            Err(err) => {
                drop(window);
                return Err(err.into());
            }
        };
        if let Err(err) = upload_asset(&mut surface, &asset) {
            drop(surface);
            drop(context);
            drop(window);
            return Err(err);
        }
        let accent_hex = asset_accent_hex(&asset);
        let mut slot = Slot {
            surface: Some(surface),
            index: monitor.index,
            device_name: monitor.device_name.clone(),
            primary: monitor.primary,
            config: config.clone(),
            asset,
            fit,
            state: RunState::Playing,
            message: None,
            accent_hex,
            user_paused: false,
            auto_paused: false,
            elapsed: 0.0,
            last_present: None,
            dirty: true,
            media_origin: None,
            video_retry: None,
            window,
        };
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        present(&mut slot, self.pointer, on_battery, telemetry);
        if let Some(context) = context {
            self.gpu = Some(context);
        }
        self.slots.insert(monitor.device_name.clone(), slot);
        Ok(())
    }

    fn replace_slot(
        &mut self,
        monitor: &DisplayMonitor,
        config: &WallpaperConfig,
        asset: Asset,
        fit: iris_render::Fit,
    ) -> Result<(), Error> {
        let Some(existing) = self.slots.get(&monitor.device_name) else {
            return Err(Error::InvalidTarget(format!(
                "output {} disappeared",
                monitor.device_name
            )));
        };
        // Video slots have no wgpu swapchain (mpv draws into the window), so
        // a change to or from video rebuilds the slot instead of swapping
        // assets on one window.
        if matches!(asset, Asset::Video(_)) || existing.surface.is_none() {
            self.slots.remove(&monitor.device_name);
            if self.slots.is_empty() {
                self.gpu = None;
            }
            return self.create_slot(monitor, config, asset, fit);
        }
        let pointer = self.pointer;
        let on_battery = self.telemetry.snapshot().on_battery;
        let telemetry = crate::policy::telemetry_frame(&self.telemetry);
        let Some(slot) = self.slots.get_mut(&monitor.device_name) else {
            return Err(Error::InvalidTarget(format!(
                "output {} disappeared",
                monitor.device_name
            )));
        };
        slot.window
            .move_to(monitor.x, monitor.y, monitor.width_px, monitor.height_px)?;
        let (rw, rh) = render_size(config, monitor);
        let Some(surface) = slot.surface.as_mut() else {
            return Err(Error::Load("video slot has no surface".to_owned()));
        };
        surface.resize(rw, rh)?;
        upload_asset(surface, &asset)?;
        slot.config = config.clone();
        slot.accent_hex = asset_accent_hex(&asset);
        slot.asset = asset;
        slot.fit = fit;
        slot.state = RunState::Playing;
        slot.user_paused = false;
        slot.auto_paused = false;
        slot.message = None;
        slot.index = monitor.index;
        slot.primary = monitor.primary;
        slot.elapsed = 0.0;
        slot.last_present = None;
        slot.media_origin = None;
        slot.dirty = true;
        present(slot, pointer, on_battery, telemetry);
        Ok(())
    }

    fn clear(&mut self, target: &MonitorTarget) -> Result<ResponseBody, Error> {
        if matches!(target, MonitorTarget::All) {
            self.broadcast = None;
            self.web_broadcast = None;
            self.webs.clear();
        }
        let gpu = match self.matching(target) {
            Ok(names) => names,
            Err(Error::InvalidTarget(_)) => Vec::new(),
            Err(err) => return Err(err),
        };
        let web = self.web_names(target)?;
        if gpu.is_empty() && web.is_empty() && !matches!(target, MonitorTarget::All) {
            return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
        }
        for name in gpu {
            self.slots.remove(&name);
        }
        for name in web {
            self.webs.remove(&name);
        }
        if self.slots.is_empty() {
            self.gpu = None;
        }
        if self.slots.is_empty() && self.webs.is_empty() {
            forget_active();
            // Nothing is showing any more. Put the Windows desktop
            // picture that was there before Furis back.
            restore_original_wallpaper();
        }
        Ok(ResponseBody::Ack)
    }

    fn set_paused(
        &mut self,
        target: Option<MonitorTarget>,
        paused: bool,
    ) -> Result<ResponseBody, Error> {
        let (gpu, web) = match target.as_ref() {
            None => (
                self.slots.keys().cloned().collect::<Vec<_>>(),
                self.webs.keys().cloned().collect::<Vec<_>>(),
            ),
            Some(target) => {
                let gpu = match self.matching(target) {
                    Ok(names) => names,
                    Err(Error::InvalidTarget(_)) => Vec::new(),
                    Err(err) => return Err(err),
                };
                let web = self.web_names(target)?;
                if gpu.is_empty() && web.is_empty() && !matches!(target, MonitorTarget::All) {
                    return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
                }
                (gpu, web)
            }
        };
        for name in gpu {
            if let Some(slot) = self.slots.get_mut(&name) {
                if paused {
                    slot.state = RunState::Paused;
                    slot.user_paused = true;
                    slot.auto_paused = false;
                    pause_media(&mut slot.asset);
                } else if slot.state == RunState::Paused {
                    slot.user_paused = false;
                    slot.auto_paused = false;
                    slot.state = RunState::Playing;
                    slot.last_present = None;
                    slot.media_origin = None;
                    slot.dirty = true;
                    resume_media(slot);
                }
            }
        }
        for name in web {
            if let Some(slot) = self.webs.get_mut(&name) {
                if paused {
                    crate::loader::user_pause(slot);
                } else {
                    crate::loader::user_resume(slot);
                }
            }
        }
        Ok(ResponseBody::Ack)
    }

    /// Tray Mute and volume changes without a full re-apply.
    fn set_audio(
        &mut self,
        target: Option<&MonitorTarget>,
        muted: Option<bool>,
        volume: Option<f32>,
    ) -> Result<ResponseBody, Error> {
        let names: Vec<String> = match target {
            None => self.slots.keys().cloned().collect(),
            Some(target) => self.matching(target).unwrap_or_default(),
        };
        for name in names {
            if let Some(slot) = self.slots.get_mut(&name) {
                if let Some(value) = muted {
                    slot.config.playback.muted = value;
                }
                if let Some(value) = volume {
                    slot.config.volume = value;
                }
                let gain =
                    crate::policy::effective_gain(slot.config.playback.muted, slot.config.volume);
                // A muted wallpaper opens mpv with no audio device, so a later
                // unmute has to restart the player once to get sound. Keep the
                // saved options current even when no player is running (deep
                // sleep), so the next start uses the new audio setting.
                let muted_now = slot.config.playback.muted;
                let volume_now = slot.config.volume;
                let scale = slot.config.scale;
                let mut restart_video = false;
                if let Asset::Video(video) = &mut slot.asset {
                    let audio_less = video.options.muted || video.options.volume <= 0.0;
                    video.options.muted = muted_now;
                    video.options.volume = volume_now;
                    if let Some(player) = &video.player {
                        if gain > 0.0 && audio_less {
                            restart_video = true;
                        } else {
                            player.set_volume(gain);
                        }
                    }
                }
                if restart_video {
                    if let Asset::Video(video) = &mut slot.asset {
                        video.player = None;
                    }
                    let paused = slot.state != RunState::Playing;
                    match start_video(&mut slot.asset, &slot.window, scale) {
                        Ok(()) => {
                            if paused {
                                if let Asset::Video(video) = &slot.asset {
                                    if let Some(player) = &video.player {
                                        player.set_paused(true);
                                    }
                                }
                            }
                        }
                        Err(err) => tracing::warn!("restart mpv for audio: {err}"),
                    }
                }
            }
        }
        if let Some(bc) = &mut self.broadcast {
            if let Some(value) = muted {
                bc.playback.muted = value;
            }
            if let Some(value) = volume {
                bc.volume = value;
            }
        }
        let web_names: Vec<String> = match target {
            None => self.webs.keys().cloned().collect(),
            Some(target) => self.web_names(target).unwrap_or_default(),
        };
        for name in web_names {
            if let Some(slot) = self.webs.get_mut(&name) {
                if let Some(value) = muted {
                    slot.config.playback.muted = value;
                }
                if let Some(value) = volume {
                    slot.config.volume = value;
                }
            }
        }
        Ok(ResponseBody::Ack)
    }

    fn web_names(&self, target: &MonitorTarget) -> Result<Vec<String>, Error> {
        let names: Vec<String> = match target {
            MonitorTarget::All => self.webs.keys().cloned().collect(),
            MonitorTarget::Primary => self
                .webs
                .values()
                .filter(|slot| slot.primary)
                .map(|slot| slot.connector.clone())
                .collect(),
            MonitorTarget::Index { index } => self
                .webs
                .values()
                .filter(|slot| slot.index == *index)
                .map(|slot| slot.connector.clone())
                .collect(),
            MonitorTarget::Connector { name } => self
                .webs
                .values()
                .filter(|slot| slot.connector == *name)
                .map(|slot| slot.connector.clone())
                .collect(),
            _ => return Err(Error::Unsupported(format!("monitor target {target}"))),
        };
        Ok(names)
    }

    fn matching(&self, target: &MonitorTarget) -> Result<Vec<String>, Error> {
        let names: Vec<String> = match target {
            MonitorTarget::All => self.slots.keys().cloned().collect(),
            MonitorTarget::Primary => self
                .slots
                .values()
                .filter(|slot| slot.primary)
                .map(|slot| slot.device_name.clone())
                .collect(),
            MonitorTarget::Index { index } => self
                .slots
                .values()
                .filter(|slot| slot.index == *index)
                .map(|slot| slot.device_name.clone())
                .collect(),
            MonitorTarget::Connector { name } => self
                .slots
                .values()
                .filter(|slot| slot.device_name == *name)
                .map(|slot| slot.device_name.clone())
                .collect(),
            _ => return Err(Error::Unsupported(format!("monitor target {target}"))),
        };
        if names.is_empty() && !matches!(target, MonitorTarget::All) {
            return Err(Error::InvalidTarget(format!("no wallpaper on {target}")));
        }
        Ok(names)
    }
}

/// A pending frame is urgent only while the slot plays.
///
/// `present` returns early for a paused or failed slot, so `dirty` stays set.
/// Counting that as work would spin the loop at full speed.
fn pause_media(asset: &mut Asset) {
    match asset {
        Asset::Video(video) => {
            if let Some(player) = &video.player {
                player.set_paused(true);
            }
            if video.paused_at.is_none() {
                video.paused_at = Some(Instant::now());
            }
        }
        Asset::Gif(gif) => gif.clock.pause(),
        Asset::Still(_) | Asset::Scene(_) => {}
    }
}

/// Resume a paused slot. A video whose mpv was dropped by deep sleep starts
/// a fresh player and continues from the remembered position.
fn resume_media(slot: &mut Slot) {
    let Slot {
        asset,
        window,
        config,
        ..
    } = slot;
    let needs_restart = matches!(asset, Asset::Video(video) if video.player.is_none());
    if needs_restart {
        let position = match asset {
            Asset::Video(video) => video.resume_position.take(),
            _ => None,
        };
        match start_video(asset, window, config.scale) {
            Ok(()) => {
                if let (Asset::Video(video), Some(seconds)) = (&*asset, position) {
                    if let Some(player) = &video.player {
                        player.seek(seconds);
                    }
                }
            }
            Err(err) => {
                if let Asset::Video(video) = asset {
                    video.resume_position = position;
                    tracing::warn!("resume {}: {err}", video.path.display());
                }
                return;
            }
        }
    }
    match asset {
        Asset::Video(video) => {
            video.paused_at = None;
            if let Some(player) = &video.player {
                player.set_paused(false);
            }
        }
        Asset::Gif(gif) => gif.clock.resume(),
        Asset::Still(_) | Asset::Scene(_) => {}
    }
}

/// A dirty slot only needs a frame when the daemon can actually paint it.
///
/// Video slots have no swapchain (`surface` is `None`): mpv paints into the
/// window itself, so a video left dirty by a resume or desktop reattach must
/// not keep the loop awake.
fn needs_frame(dirty: bool, state: RunState, has_surface: bool) -> bool {
    dirty && state == RunState::Playing && has_surface
}

/// Whether a scene/GIF slot keeps the daemon frame loop running.
fn animates(
    animated_asset: bool,
    state: RunState,
    battery_static: bool,
    on_battery: bool,
    dirty: bool,
) -> bool {
    state == RunState::Playing && animated_asset && !(on_battery && battery_static && !dirty)
}

fn present(
    slot: &mut Slot,
    pointer: [f32; 2],
    on_battery: bool,
    telemetry: iris_render::TelemetryFrame,
) {
    if slot.state != RunState::Playing {
        return;
    }
    // mpv video paints into the window itself and paces its own frames. It
    // has no swapchain, so clear any dirty flag set by resume/reattach.
    let Some(surface) = slot.surface.as_mut() else {
        slot.dirty = false;
        return;
    };
    if on_battery && slot.config.battery_static && !slot.dirty {
        return;
    }
    if matches!(slot.asset, Asset::Still(_)) && !slot.dirty {
        return;
    }
    if matches!(slot.asset, Asset::Gif(_)) && !slot.dirty {
        let since = slot
            .media_origin
            .map_or(f64::INFINITY, |origin| origin.elapsed().as_secs_f64());
        if since < 0.05 {
            return;
        }
    }
    let cap = crate::policy::effective_fps(&slot.config, on_battery);
    if crate::policy::under_cap(slot.last_present, cap) {
        return;
    }
    let delta = match slot.last_present {
        Some(last) => {
            let seconds = last.elapsed().as_secs_f32();
            if seconds > 1.0 {
                1.0 / 60.0
            } else {
                seconds
            }
        }
        None => 1.0 / 60.0,
    } * slot.config.playback.rate;
    let elapsed = slot.elapsed;
    let fit = slot.fit;
    let (width, height) = surface.size();
    let viewport = [width as f32, height as f32];
    let prepared = match &mut slot.asset {
        Asset::Still(texture) => Prep::Still {
            image_width: texture.width,
            image_height: texture.height,
        },
        Asset::Scene(scene) => Prep::Scene(scene.runtime.tick(delta, pointer, viewport, elapsed)),
        Asset::Video(_) => return,
        Asset::Gif(gif) => {
            let media = gif.clock.seconds();
            let index = gif.player.index_at(media);
            if index != gif.shown_index || slot.dirty {
                let frame = gif.player.frame_at(media);
                if let Err(err) = surface.upload_rgba(frame.width, frame.height, &frame.rgba) {
                    slot.state = RunState::Failed;
                    slot.message = Some(err.to_string());
                }
                gif.shown_index = index;
            }
            let (w, h) = gif.player.size();
            Prep::Still {
                image_width: w,
                image_height: h,
            }
        }
    };
    let drawn = match prepared {
        Prep::Still {
            image_width,
            image_height,
        } => surface.draw(DrawParams {
            time: elapsed + delta,
            delta_time: delta,
            fit,
            image_width,
            image_height,
        }),
        Prep::Scene(tick) => {
            let draw = SceneDraw {
                time: elapsed + delta,
                delta_time: delta,
                pointer,
                viewport,
                audio_spectrum_16: tick.audio16,
                audio_spectrum_64: tick.audio64,
                clear: tick.clear,
                instances: &tick.instances,
                spans: &tick.spans,
                telemetry,
            };
            surface.draw_scene(&draw)
        }
    };
    match drawn {
        Ok(()) => {
            slot.last_present = Some(Instant::now());
            slot.media_origin = Some(Instant::now());
            slot.elapsed = elapsed + delta;
            slot.state = RunState::Playing;
            slot.message = None;
            slot.dirty = false;
        }
        Err(err) => {
            slot.state = RunState::Failed;
            slot.message = Some(err.to_string());
        }
    }
}

enum Prep {
    Still { image_width: u32, image_height: u32 },
    Scene(iris_scene::Tick),
}

fn playlist_random_pick(length: usize) -> usize {
    if length == 0 {
        return 0;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|span| span.as_nanos() as u64)
        .unwrap_or(0);
    ((nanos ^ u64::from(std::process::id())) % length as u64) as usize
}

fn is_gif(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("gif"))
}

/// Open the slot's mpv process into its wallpaper window and apply fit.
fn start_video(asset: &mut Asset, window: &DesktopWindow, scale: ScaleMode) -> Result<(), Error> {
    let Asset::Video(video) = asset else {
        return Ok(());
    };
    let player = VideoPlayer::open(&video.path, video.options, window.hwnd())?;
    player.set_fit(fit_mode(scale));
    video.player = Some(player);
    Ok(())
}

fn fit_mode(mode: ScaleMode) -> FitMode {
    match mode {
        ScaleMode::Fill => FitMode::Fill,
        ScaleMode::Fit => FitMode::Fit,
        ScaleMode::Stretch => FitMode::Stretch,
        ScaleMode::Center => FitMode::Center,
    }
}

fn playback_of(config: &WallpaperConfig, decode_size: Option<(u32, u32)>) -> PlaybackOptions {
    PlaybackOptions {
        looping: config.playback.looping,
        muted: config.playback.muted,
        volume: config.volume,
        rate: config.playback.rate,
        fps_cap: crate::policy::effective_fps(config, false),
        render_scale: config.render_scale.clamp(0.5, 1.0),
        decode_size,
    }
}

fn render_size(config: &WallpaperConfig, monitor: &DisplayMonitor) -> (u32, u32) {
    let scale = config.render_scale.clamp(0.5, 1.0);
    (
        ((monitor.width_px as f32 * scale).max(1.0)) as u32,
        ((monitor.height_px as f32 * scale).max(1.0)) as u32,
    )
}

fn render_gpu_of(config: &WallpaperConfig) -> iris_render::GpuPreference {
    match config.gpu_preference {
        iris_core::GpuPreference::Auto => iris_render::GpuPreference::Auto,
        iris_core::GpuPreference::Discrete => iris_render::GpuPreference::Discrete,
        iris_core::GpuPreference::Integrated => iris_render::GpuPreference::Integrated,
    }
}

fn asset_accent_hex(asset: &Asset) -> Option<String> {
    match asset {
        Asset::Still(texture) => crate::load::average_texture_hex(texture),
        Asset::Gif(gif) => {
            let frame = gif.player.frame_at(0.0);
            crate::load::average_rgba_hex(frame.width, frame.height, &frame.rgba)
        }
        // mpv keeps its frames on the GPU; there is no picture to sample.
        Asset::Video(_) => None,
        Asset::Scene(scene) => scene
            .package
            .images
            .first()
            .and_then(|image| crate::load::average_texture_hex(image)),
    }
}

fn load_asset(config: &WallpaperConfig, decode_size: Option<(u32, u32)>) -> Result<Asset, Error> {
    let options = playback_of(config, decode_size);
    match &config.source {
        WallpaperSource::Video { path } => {
            // mpv needs the wallpaper window, so the player opens in
            // `create_slot`; the asset only carries the path and options.
            return Ok(Asset::Video(VideoAsset {
                player: None,
                path: path.clone(),
                options,
                paused_at: None,
                resume_position: None,
            }));
        }
        WallpaperSource::Image { path } if is_gif(path) => {
            let player = Arc::new(GifPlayer::open(path)?);
            return Ok(Asset::Gif(GifAsset {
                player,
                clock: MediaClock::new(config.playback.rate),
                shown_index: usize::MAX,
            }));
        }
        _ => {}
    }
    match prepare_scene(&config.source)? {
        Some(package) => {
            let package = Arc::new(package);
            Ok(Asset::Scene(SceneAsset {
                runtime: SceneRuntime::new((*package).clone()),
                package,
            }))
        }
        None => Ok(Asset::Still(Arc::new(load_source(&config.source)?))),
    }
}

fn clone_asset(asset: &Asset) -> Asset {
    match asset {
        Asset::Still(texture) => Asset::Still(Arc::clone(texture)),
        Asset::Scene(scene) => {
            let package = Arc::clone(&scene.package);
            Asset::Scene(SceneAsset {
                runtime: SceneRuntime::new((*package).clone()),
                package,
            })
        }
        Asset::Video(video) => {
            // One mpv process per slot: each monitor opens its own player for
            // the same file in `create_slot`.
            Asset::Video(VideoAsset {
                player: None,
                path: video.path.clone(),
                options: video.options,
                paused_at: None,
                resume_position: None,
            })
        }
        Asset::Gif(gif) => Asset::Gif(GifAsset {
            player: Arc::clone(&gif.player),
            clock: MediaClock::new(gif.clock.rate),
            shown_index: usize::MAX,
        }),
    }
}

fn upload_asset(surface: &mut WallpaperSurface, asset: &Asset) -> Result<(), Error> {
    match asset {
        Asset::Still(texture) => surface.upload(texture).map_err(Error::from),
        Asset::Scene(scene) => {
            let images = scene
                .package
                .images
                .iter()
                .map(|image| image.as_ref())
                .collect::<Vec<_>>();
            surface.upload_scene_images(&images).map_err(Error::from)
        }
        // mpv draws into the window; nothing is uploaded to the surface.
        Asset::Video(_) => Ok(()),
        Asset::Gif(gif) => {
            let frame = gif.player.frame_at(0.0);
            surface
                .upload_rgba(frame.width, frame.height, &frame.rgba)
                .map_err(Error::from)
        }
    }
}

fn virtual_display(target: &MonitorTarget) -> Result<Vec<DisplayMonitor>, Error> {
    let monitor = DisplayMonitor {
        index: 0,
        device_name: "virtual-0".to_owned(),
        x: 0,
        y: 0,
        width_px: 1920,
        height_px: 1080,
        scale: 1.0,
        primary: true,
        refresh_millihz: Some(60_000),
    };
    match target {
        MonitorTarget::All | MonitorTarget::Primary => Ok(vec![monitor]),
        MonitorTarget::Index { index } if *index == 0 => Ok(vec![monitor]),
        MonitorTarget::Connector { name } if name == "virtual-0" => Ok(vec![monitor]),
        MonitorTarget::Index { index } => {
            Err(Error::InvalidTarget(format!("no output at index {index}")))
        }
        MonitorTarget::Connector { name } => {
            Err(Error::InvalidTarget(format!("unknown connector {name}")))
        }
        _ => Err(Error::Unsupported(format!("monitor target {target}"))),
    }
}

fn resolve(
    monitors: &[DisplayMonitor],
    target: &MonitorTarget,
) -> Result<Vec<DisplayMonitor>, Error> {
    match target {
        MonitorTarget::All => {
            if monitors.is_empty() {
                Err(Error::InvalidTarget("no outputs".to_owned()))
            } else {
                Ok(monitors.to_vec())
            }
        }
        MonitorTarget::Primary => monitors
            .iter()
            .find(|monitor| monitor.primary)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget("no primary output".to_owned())),
        MonitorTarget::Index { index } => monitors
            .iter()
            .find(|monitor| monitor.index == *index)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget(format!("no output at index {index}"))),
        MonitorTarget::Connector { name } => monitors
            .iter()
            .find(|monitor| monitor.device_name == *name)
            .cloned()
            .map(|monitor| vec![monitor])
            .ok_or_else(|| Error::InvalidTarget(format!("unknown connector {name}"))),
        _ => Err(Error::Unsupported(format!("monitor target {target}"))),
    }
}

fn map_fit(mode: ScaleMode) -> iris_render::Fit {
    match mode {
        ScaleMode::Fill => iris_render::Fit::Fill,
        ScaleMode::Fit => iris_render::Fit::Fit,
        ScaleMode::Stretch => iris_render::Fit::Stretch,
        ScaleMode::Center => iris_render::Fit::Center,
    }
}

fn frame_ok(id: RequestId, body: ResponseBody) -> Vec<u8> {
    match IpcResponse::success(id, body).to_frame() {
        Ok(frame) => frame,
        Err(err) => {
            tracing::error!("encode response: {err}");
            Vec::new()
        }
    }
}

fn frame_err(id: RequestId, body: IpcErrorBody) -> Vec<u8> {
    match IpcResponse::failure(id, body).to_frame() {
        Ok(frame) => frame,
        Err(err) => {
            tracing::error!("encode error response: {err}");
            Vec::new()
        }
    }
}

fn frame_core(id: RequestId, err: &iris_core::Error) -> Vec<u8> {
    frame_err(id, IpcErrorBody::from_core(err))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dirty_slot_is_urgent_only_while_it_plays_and_can_present() {
        assert!(needs_frame(true, RunState::Playing, true));
        // A paused or failed slot keeps `dirty`, because `present` returns
        // before it clears the flag. That must not wake the loop.
        assert!(!needs_frame(true, RunState::Paused, true));
        assert!(!needs_frame(true, RunState::Failed, true));
        assert!(!needs_frame(false, RunState::Playing, true));
        // A video slot has no surface; mpv paces its own frames.
        assert!(!needs_frame(true, RunState::Playing, false));
    }

    #[test]
    fn a_battery_static_scene_stops_the_frame_loop_after_its_first_frame() {
        // First frame (dirty) must still be painted.
        assert!(animates(true, RunState::Playing, true, true, true));
        // Once painted, battery_static turns animation off.
        assert!(!animates(true, RunState::Playing, true, true, false));
        // On AC power it keeps animating.
        assert!(animates(true, RunState::Playing, true, false, false));
        // A scene without battery_static animates normally.
        assert!(animates(true, RunState::Playing, false, true, false));
        assert!(!animates(false, RunState::Playing, false, true, true));
    }

    #[test]
    fn mpv_restart_backoff_grows_and_is_capped() {
        assert_eq!(video_restart_delay(1), Duration::from_secs(2));
        assert_eq!(video_restart_delay(2), Duration::from_secs(4));
        assert_eq!(video_restart_delay(3), Duration::from_secs(8));
        // Never beyond the cap, however many attempts were made.
        assert_eq!(video_restart_delay(5), VIDEO_RESTART_MAX_DELAY);
        assert_eq!(video_restart_delay(u32::MAX), VIDEO_RESTART_MAX_DELAY);
    }
}

fn save_active(config: &WallpaperConfig) -> Result<(), Error> {
    let path = iris_core::state_dir().join("active-wallpaper.json");
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| Error::Io(err.to_string()))?;
    }
    let bytes = serde_json::to_vec_pretty(config)
        .map_err(|err| Error::Load(format!("save wallpaper: {err}")))?;
    let temporary = path.with_extension("json.tmp");
    std::fs::write(&temporary, bytes).map_err(|err| Error::Io(err.to_string()))?;
    std::fs::rename(&temporary, &path).map_err(|err| Error::Io(err.to_string()))?;
    Ok(())
}

/// Write `bytes` beside `path`, then rename over it. Same pattern as
/// `save_active`, minus the error return this caller does not need.
fn write_state_atomically(path: &std::path::Path, bytes: &[u8]) {
    let temporary = path.with_extension("tmp");
    if let Err(err) = std::fs::write(&temporary, bytes) {
        tracing::warn!("write {}: {err}", path.display());
        return;
    }
    if let Err(err) = std::fs::rename(&temporary, path) {
        tracing::warn!("save {}: {err}", path.display());
    }
}

fn load_active() -> Option<WallpaperConfig> {
    let path = iris_core::state_dir().join("active-wallpaper.json");
    let bytes = std::fs::read(&path).ok()?;
    let config: WallpaperConfig = serde_json::from_slice(&bytes).ok()?;
    config.validate().ok()?;
    Some(config)
}

fn forget_active() {
    let path = iris_core::state_dir().join("active-wallpaper.json");
    if path.is_file() {
        let _ = std::fs::remove_file(&path);
    }
}

// The Windows desktop picture that was in place before the first apply.
// WorkerW covers it while a wallpaper plays. Stop and uninstall put it
// back, so the desktop never ends up blank after Furis leaves.
fn original_wallpaper_path() -> PathBuf {
    iris_core::state_dir().join("original-wallpaper.txt")
}

/// Save the current Windows desktop picture once. An empty value (solid
/// color or slideshow) is skipped: there is no single file to restore,
/// and an empty save must never overwrite a real one from an earlier run.
fn remember_original_wallpaper() {
    let path = original_wallpaper_path();
    if path.is_file() {
        return;
    }
    let current = iris_backend_windows::desktop_wallpaper_path();
    if current.trim().is_empty() {
        return;
    }
    if let Some(parent) = path.parent() {
        if let Err(err) = std::fs::create_dir_all(parent) {
            tracing::warn!("save original wallpaper dir: {err}");
            return;
        }
    }
    // Plain text, one path per line. The uninstaller reads this file with
    // FileRead, so the NSIS side needs no JSON parser.
    write_state_atomically(&path, current.as_bytes());
}

/// Put back the saved Windows desktop picture and forget it. A missing or
/// empty save is not an error: the desktop already shows whatever Windows
/// has, and there is nothing of ours to undo.
fn restore_original_wallpaper() {
    let path = original_wallpaper_path();
    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return,
    };
    let wallpaper = content.lines().next().unwrap_or("").trim();
    if wallpaper.is_empty() {
        return;
    }
    match iris_backend_windows::set_desktop_wallpaper(wallpaper) {
        Ok(()) => {
            tracing::info!("restored the previous Windows desktop wallpaper");
            let _ = std::fs::remove_file(&path);
        }
        Err(err) => tracing::warn!("restore original wallpaper: {err}"),
    }
}
