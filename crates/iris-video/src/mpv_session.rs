//! Windows video playback through an embedded mpv process.
//!
//! The daemon owns the desktop wallpaper window and passes its HWND to mpv
//! as `--wid`. mpv decodes with the GPU video engine (`--hwdec=auto-safe`)
//! and renders straight into that window through D3D11 (`--vo=gpu-next`,
//! `--gpu-api=d3d11`). Frames never enter this process, so there is no CPU
//! decode and no copy from GPU memory to the CPU and back.
//!
//! Pause, volume, and fit are sent over mpv's JSON IPC pipe. mpv runs in a
//! job object with kill-on-close, so it cannot outlive the daemon.

use std::collections::VecDeque;
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

use crate::error::Error;

const OPEN_WAIT: Duration = Duration::from_secs(10);
const QUIT_WAIT: Duration = Duration::from_millis(700);
const RETRY: Duration = Duration::from_millis(20);
/// Recent mpv stderr lines kept for the error message when mpv exits early.
const DIAG_LINES: usize = 8;

/// How the picture meets the output. Mirrors the daemon's scale modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum FitMode {
    /// Cover the output, cropping one axis.
    #[default]
    Fill,
    /// Fit inside the output, letterboxing the other axis.
    Fit,
    /// Stretch to the output size.
    Stretch,
    /// Draw at native size, centered.
    Center,
}

/// Playback knobs copied from the daemon's wallpaper config.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlaybackOptions {
    pub looping: bool,
    pub muted: bool,
    pub volume: f32,
    pub rate: f32,
    /// Kept for the config shape. mpv renders each source frame once, so a
    /// higher cap costs nothing and a lower one is not applied.
    pub fps_cap: Option<u32>,
    /// Kept for the config shape. mpv scales on the GPU.
    pub render_scale: f32,
    /// Kept for the config shape. mpv scales on the GPU.
    pub decode_size: Option<(u32, u32)>,
}

impl Default for PlaybackOptions {
    fn default() -> Self {
        Self {
            looping: true,
            muted: true,
            volume: 1.0,
            rate: 1.0,
            fps_cap: None,
            render_scale: 1.0,
            decode_size: None,
        }
    }
}

/// Locate `mpv.exe`.
///
/// `IRIS_MPV` wins when it points at a file. Otherwise look next to the
/// running executable: `mpv.exe`, `mpv/mpv.exe`, then the bundled resource
/// path `resources/mpv/mpv.exe`.
pub fn mpv_path() -> Option<PathBuf> {
    if let Some(explicit) = std::env::var_os("IRIS_MPV") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            return Some(path);
        }
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [
        dir.join("mpv.exe"),
        dir.join("mpv").join("mpv.exe"),
        dir.join("resources").join("mpv").join("mpv.exe"),
    ]
    .into_iter()
    .find(|path| path.is_file())
}

/// Command line for one embedded mpv. The media file is passed separately so
/// paths with odd characters stay intact as an OS string.
fn mpv_args(options: &PlaybackOptions, parent_wid: isize, pipe: &str) -> Vec<String> {
    let mut args: Vec<String> = [
        "--no-config",
        "--player-operation-mode=cplayer",
        "--vo=gpu-next",
        "--gpu-api=d3d11",
        "--hwdec=auto-safe",
        // Wallpaper defaults: the full libplacebo pipeline and the decoder's
        // default frame pools cost about 25% more memory and twice the GPU
        // 3D time on a 4K clip with no visible difference on the desktop.
        // Zero extra decode frames and four decoder threads keep the
        // hardware surface pool and the software fallback lean; dumb mode
        // drops the f16 scaling pipeline for bilinear output.
        "--hwdec-extra-frames=0",
        "--vd-lavc-threads=4",
        "--gpu-dumb-mode=yes",
        "--force-window=yes",
        "--no-border",
        "--no-window-dragging",
        "--no-input-default-bindings",
        "--input-cursor=no",
        "--cursor-autohide=no",
        "--stop-screensaver=no",
        "--media-controls=no",
        "--no-osc",
        "--no-osd-bar",
        "--osd-level=0",
        "--no-sub",
        "--sub-auto=no",
        "--keep-open=yes",
        // Info-level logging writes a line for every playback event; the
        // reader thread only needs warnings/errors for diagnostics.
        "--msg-level=all=warn",
    ]
    .iter()
    .map(|flag| (*flag).to_owned())
    .collect();
    args.push(format!("--wid={parent_wid}"));
    args.push(if options.looping {
        "--loop-file=inf".to_owned()
    } else {
        "--loop-file=no".to_owned()
    });
    args.push(format!("--input-ipc-server={pipe}"));
    let rate = if options.rate.is_finite() && options.rate > 0.0 {
        options.rate
    } else {
        1.0
    };
    args.push(format!("--speed={rate}"));
    if options.muted || !options.volume.is_finite() || options.volume <= 0.0 {
        // A muted wallpaper never opens the audio device.
        args.push("--mute=yes".to_owned());
        args.push("--no-audio".to_owned());
    } else {
        let percent = (options.volume.clamp(0.0, 1.0) * 100.0).round();
        args.push(format!("--volume={percent}"));
    }
    args
}

fn unique_pipe_name() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let seq = NEXT.fetch_add(1, Ordering::Relaxed);
    format!(r"\\.\pipe\furis-mpv-{}-{seq}", std::process::id())
}

/// Parse one `get_property` reply line from mpv's JSON IPC. Returns `None`
/// for lines that are not request replies, `Some(value)` for a reply
/// (`value` is `None` when the property is unavailable or the call failed).
fn parse_reply_position(line: &str) -> Option<Option<f64>> {
    if !line.contains("\"request_id\"") {
        return None;
    }
    if !line.contains("\"error\":\"success\"") {
        return Some(None);
    }
    let start = line.find("\"data\":")? + 7;
    let rest = &line[start..];
    let end = rest.find([',', '}']).unwrap_or(rest.len());
    Some(rest[..end].trim().parse::<f64>().ok())
}

/// JSON IPC commands that apply a fit mode.
fn fit_commands(fit: FitMode) -> [[&'static str; 2]; 3] {
    let (keep_aspect, panscan, unscaled) = match fit {
        FitMode::Fill => ("yes", "1.0", "no"),
        FitMode::Fit => ("yes", "0.0", "no"),
        FitMode::Stretch => ("no", "0.0", "no"),
        FitMode::Center => ("yes", "0.0", "yes"),
    };
    [
        ["video-unscaled", unscaled],
        ["keepaspect", keep_aspect],
        ["panscan", panscan],
    ]
}

/// A job object that kills mpv when the last handle closes. The daemon holds
/// the only handle, so a daemon crash cannot leave a stray mpv on the desktop.
struct KillOnClose(HANDLE);

// SAFETY: a job handle is a kernel object handle; it can be released from any
// thread that holds it, and shared references only pass the handle value on.
unsafe impl Send for KillOnClose {}
unsafe impl Sync for KillOnClose {}

impl KillOnClose {
    fn new() -> Option<Self> {
        // SAFETY: both arguments are null, which asks for an unnamed job with
        // default security. The handle is owned by the returned value.
        unsafe {
            let job = CreateJobObjectW(None, PCWSTR::null()).ok()?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let set = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if set.is_err() {
                let _ = CloseHandle(job);
                return None;
            }
            Some(Self(job))
        }
    }

    fn attach(&self, child: &Child) -> bool {
        use std::os::windows::io::AsRawHandle;
        // SAFETY: the child is alive and its process handle is valid for the
        // duration of the call.
        let handle = HANDLE(child.as_raw_handle());
        unsafe { AssignProcessToJobObject(self.0, handle) }.is_ok()
    }
}

impl Drop for KillOnClose {
    fn drop(&mut self) {
        // SAFETY: the handle came from CreateJobObjectW and is closed once.
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

struct Inner {
    /// Bounded IPC commands, drained by a dedicated writer thread. Sending
    /// never waits on a blocked pipe write, so a hung mpv cannot stall the
    /// daemon tick or the tray.
    pipe: Mutex<Option<mpsc::SyncSender<String>>>,
    child: Mutex<Option<Child>>,
    ready: Arc<AtomicBool>,
    /// Set when the writer thread hits an IPC error. Kept as an `Arc` so the
    /// writer captures only the flag, not the whole `Inner` (which holds the
    /// job handle and is not `Sync`).
    ipc_failed: Arc<AtomicBool>,
    diag: Arc<Mutex<VecDeque<String>>>,
    /// mpv process id while it runs, so telemetry can count its CPU and RAM.
    pid: u32,
    /// Write side of the event pipe. Requests sent here get their reply
    /// (with a request_id) on the reader thread; the writer pipe never reads.
    query: Mutex<Option<File>>,
    /// One-shot `time-pos` reply slot, filled by the IPC reader thread.
    pending_position: Arc<Mutex<Option<mpsc::SyncSender<Option<f64>>>>>,
    _job: Option<KillOnClose>,
}

impl Inner {
    fn untrack(&self) {
        iris_telemetry::untrack_child(self.pid);
    }

    fn send_line(&self, line: &str) -> bool {
        if self.ipc_failed.load(Ordering::Acquire) {
            return false;
        }
        let Ok(guard) = self.pipe.lock() else {
            return false;
        };
        let Some(tx) = guard.as_ref() else {
            return false;
        };
        // Bounded queue: when mpv is stuck, drop the command instead of
        // growing a backlog the writer can never drain.
        tx.try_send(line.to_owned()).is_ok()
    }

    fn exited(&self) -> bool {
        let Ok(mut guard) = self.child.lock() else {
            return true;
        };
        match guard.as_mut() {
            Some(child) => match child.try_wait() {
                Ok(Some(_)) | Err(_) => {
                    drop(guard);
                    self.untrack();
                    true
                }
                Ok(None) => false,
            },
            None => true,
        }
    }

    fn failure(&self, path: &Path) -> Error {
        let detail = self.diag.lock().ok().and_then(|lines| {
            lines
                .iter()
                .rev()
                .find(|line| {
                    let lower = line.to_lowercase();
                    lower.contains("[e]") || lower.contains("failed") || lower.contains("error")
                })
                .cloned()
        });
        match detail {
            Some(detail) => Error::decode(path, format!("mpv could not play this file: {detail}")),
            None => Error::decode(path, "mpv could not play this file"),
        }
    }
}

impl Drop for Inner {
    fn drop(&mut self) {
        let _ = self.send_line(r#"{"command":["quit"]}"#);
        // Close the queue after the quit command so the writer drains it and
        // exits. A blocked writer is released when the child is killed below.
        if let Ok(mut guard) = self.pipe.lock() {
            *guard = None;
        }
        let mut guard = match self.child.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(mut child) = guard.take() {
            let deadline = Instant::now() + QUIT_WAIT;
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    _ if Instant::now() >= deadline => {
                        let _ = child.kill();
                        let _ = child.wait();
                        break;
                    }
                    _ => thread::sleep(Duration::from_millis(10)),
                }
            }
        }
        self.untrack();
    }
}

/// A running mpv process embedded in a wallpaper window. Cloning shares it.
#[derive(Clone)]
pub struct VideoPlayer {
    inner: Arc<Inner>,
}

impl VideoPlayer {
    /// Start mpv for `path`, drawing into the window `parent_wid`.
    ///
    /// Waits until mpv has created its video output, so a file mpv cannot
    /// open fails here and the daemon can report it.
    pub fn open(path: &Path, options: PlaybackOptions, parent_wid: isize) -> Result<Self, Error> {
        let meta =
            std::fs::symlink_metadata(path).map_err(|err| Error::open(path, err.to_string()))?;
        if !meta.file_type().is_file() {
            return Err(Error::open(path, "not a regular file"));
        }
        if parent_wid == 0 {
            return Err(Error::open(path, "the wallpaper window is missing"));
        }
        let exe = mpv_path().ok_or_else(|| {
            Error::open(
                path,
                "mpv.exe was not found. Put mpv.exe next to Furis, or set IRIS_MPV to its path.",
            )
        })?;
        let pipe = unique_pipe_name();
        let args = mpv_args(&options, parent_wid, &pipe);
        let mut command = Command::new(&exe);
        command
            .args(&args)
            .arg(path)
            .stdin(Stdio::null())
            // mpv on Windows writes its terminal messages to stdout, not
            // stderr. Kept as diagnostics and for the hardware decoding line.
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if let Some(dir) = exe.parent() {
            command.current_dir(dir);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        let mut child = command
            .spawn()
            .map_err(|err| Error::open(path, format!("start mpv: {err}")))?;
        let child_pid = child.id();
        iris_telemetry::track_child(child_pid);
        let job = KillOnClose::new();
        if let Some(job) = &job {
            if !job.attach(&child) {
                tracing::warn!("could not place mpv in a job object");
            }
        }

        let diag = Arc::new(Mutex::new(VecDeque::new()));
        if let Some(output) = child.stdout.take() {
            let diag = Arc::clone(&diag);
            let _ = thread::Builder::new()
                .name("iris-mpv-log".to_owned())
                .spawn(move || {
                    let reader = BufReader::new(output);
                    for line in reader.lines().map_while(Result::ok) {
                        let line = line.trim().to_owned();
                        if line.is_empty() {
                            continue;
                        }
                        if let Ok(mut lines) = diag.lock() {
                            if lines.len() >= DIAG_LINES {
                                lines.pop_front();
                            }
                            lines.push_back(line.clone());
                        }
                        if line.contains("Using hardware decoding") {
                            tracing::info!(target: "iris_video::mpv", "{line}");
                        } else if line.contains("[e]") || line.contains("Failed to open") {
                            tracing::warn!(target: "iris_video::mpv", "{line}");
                        } else {
                            tracing::debug!(target: "iris_video::mpv", "{line}");
                        }
                    }
                });
        }

        let pending_position: Arc<Mutex<Option<mpsc::SyncSender<Option<f64>>>>> =
            Arc::new(Mutex::new(None));
        let inner = Arc::new(Inner {
            pipe: Mutex::new(None),
            child: Mutex::new(Some(child)),
            ready: Arc::new(AtomicBool::new(false)),
            ipc_failed: Arc::new(AtomicBool::new(false)),
            diag,
            pid: child_pid,
            query: Mutex::new(None),
            pending_position: Arc::clone(&pending_position),
            _job: job,
        });
        let deadline = Instant::now() + OPEN_WAIT;

        // mpv creates the pipe server once its core starts. Connect one
        // client for commands and a second one for events.
        let connect = |duplex: bool| -> Result<File, Error> {
            let deadline = Instant::now() + OPEN_WAIT;
            loop {
                if inner.exited() {
                    return Err(inner.failure(path));
                }
                let opened = if duplex {
                    OpenOptions::new().read(true).write(true).open(&pipe)
                } else {
                    OpenOptions::new().write(true).open(&pipe)
                };
                match opened {
                    Ok(file) => return Ok(file),
                    Err(_) if Instant::now() < deadline => thread::sleep(RETRY),
                    Err(_) => {
                        return Err(Error::decode(
                            path,
                            format!(
                                "mpv did not open its control pipe within {} s",
                                OPEN_WAIT.as_secs()
                            ),
                        ));
                    }
                }
            }
        };
        // Event client: it sends the observe_property request before the
        // reader thread starts and from then on only receives. The command
        // client below is a second connection, so a pending read never blocks
        // a command.
        let mut rx = connect(true)?;
        let observe = r#"{"command":["observe_property",1,"vo-configured"]}"#;
        rx.write_all(observe.as_bytes())
            .and_then(|()| rx.write_all(b"\n"))
            .and_then(|()| rx.flush())
            .map_err(|err| Error::decode(path, format!("mpv pipe: {err}")))?;
        let query_file = rx
            .try_clone()
            .map_err(|err| Error::decode(path, format!("mpv pipe: {err}")))?;
        if let Ok(mut guard) = inner.query.lock() {
            *guard = Some(query_file);
        }
        let tx = connect(true)?;
        let (command_tx, command_rx) = mpsc::sync_channel::<String>(32);
        let ipc_failed = Arc::clone(&inner.ipc_failed);
        thread::Builder::new()
            .name("iris-mpv-writer".to_owned())
            .spawn(move || {
                let mut pipe = tx;
                let Ok(reply_pipe) = pipe.try_clone() else {
                    ipc_failed.store(true, Ordering::Release);
                    return;
                };
                let mut replies = BufReader::new(reply_pipe);
                for line in command_rx {
                    let mut bytes = line.into_bytes();
                    bytes.push(b'\n');
                    if pipe.write_all(&bytes).and_then(|()| pipe.flush()).is_err() {
                        ipc_failed.store(true, Ordering::Release);
                        break;
                    }
                    // mpv answers every command with one JSON line. Drain it,
                    // or the unread replies fill the pipe buffer and mpv
                    // stops reading commands after a long session.
                    let mut reply = String::new();
                    match replies.read_line(&mut reply) {
                        Ok(0) | Err(_) => {
                            ipc_failed.store(true, Ordering::Release);
                            break;
                        }
                        Ok(_) => {}
                    }
                }
            })
            .map_err(|err| Error::decode(path, format!("mpv writer thread: {err}")))?;
        if let Ok(mut guard) = inner.pipe.lock() {
            *guard = Some(command_tx);
        }
        let ready = Arc::clone(&inner.ready);
        let _ = thread::Builder::new()
            .name("iris-mpv-ipc".to_owned())
            .spawn(move || {
                let reader = BufReader::new(rx);
                for line in reader.lines().map_while(Result::ok) {
                    if line.contains("\"event\":\"property-change\"")
                        && line.contains("\"name\":\"vo-configured\"")
                        && line.contains("\"data\":true")
                    {
                        ready.store(true, Ordering::Release);
                    }
                    if let Some(value) = parse_reply_position(&line) {
                        if let Ok(mut slot) = pending_position.lock() {
                            if let Some(tx) = slot.take() {
                                let _ = tx.send(value);
                            }
                        }
                    }
                }
            });

        while Instant::now() < deadline {
            if inner.ready.load(Ordering::Acquire) {
                tracing::info!(
                    target: "iris_video::mpv",
                    "video via mpv: {}",
                    path.display()
                );
                return Ok(Self { inner });
            }
            if inner.exited() {
                return Err(inner.failure(path));
            }
            thread::sleep(RETRY);
        }
        Err(Error::decode(
            path,
            format!(
                "mpv did not start video output within {} s",
                OPEN_WAIT.as_secs()
            ),
        ))
    }

    /// The mpv child is still running and its command pipe is healthy.
    pub fn is_alive(&self) -> bool {
        !self.inner.exited() && !self.inner.ipc_failed.load(Ordering::Acquire)
    }

    pub fn set_paused(&self, paused: bool) {
        let line = format!(
            r#"{{"command":["set_property","pause",{}]}}"#,
            if paused { "true" } else { "false" }
        );
        self.inner.send_line(&line);
    }

    /// Linear gain in `0.0..=1.0`. Zero mutes; a positive value unmutes and
    /// selects the audio track again (a muted wallpaper opens with no audio).
    pub fn set_volume(&self, gain: f32) {
        let gain = if gain.is_finite() {
            gain.clamp(0.0, 1.0)
        } else {
            0.0
        };
        if gain <= 0.0 {
            self.inner
                .send_line(r#"{"command":["set_property","mute",true]}"#);
            return;
        }
        let percent = (gain * 100.0).round() as u32;
        self.inner
            .send_line(r#"{"command":["set_property","aid","auto"]}"#);
        self.inner.send_line(&format!(
            r#"{{"command":["set_property","volume",{percent}]}}"#
        ));
        self.inner
            .send_line(r#"{"command":["set_property","mute",false]}"#);
    }

    pub fn set_fit(&self, fit: FitMode) {
        for [name, value] in fit_commands(fit) {
            let line = format!(r#"{{"command":["set_property","{name}","{value}"]}}"#);
            self.inner.send_line(&line);
        }
    }

    /// Current playback position in seconds, or `None` when mpv does not
    /// answer within a short deadline. Used before a paused slot drops its
    /// player so the resume continues where it stopped.
    pub fn position(&self) -> Option<f64> {
        if !self.is_alive() {
            return None;
        }
        let (tx, rx) = mpsc::sync_channel(1);
        {
            let Ok(mut slot) = self.inner.pending_position.lock() else {
                return None;
            };
            if slot.is_some() {
                return None;
            }
            *slot = Some(tx);
        }
        let line = r#"{"command":["get_property","time-pos"],"request_id":1}"#;
        let sent = {
            let Ok(mut guard) = self.inner.query.lock() else {
                return None;
            };
            match guard.as_mut() {
                Some(file) => file
                    .write_all(line.as_bytes())
                    .and_then(|()| file.write_all(b"\n"))
                    .and_then(|()| file.flush())
                    .is_ok(),
                None => false,
            }
        };
        let value = if sent {
            rx.recv_timeout(Duration::from_millis(400)).ok().flatten()
        } else {
            None
        };
        if let Ok(mut slot) = self.inner.pending_position.lock() {
            *slot = None;
        }
        value.filter(|seconds| seconds.is_finite() && *seconds >= 0.0)
    }

    /// Jump to `seconds` from the start of the file.
    pub fn seek(&self, seconds: f64) {
        if !seconds.is_finite() || seconds <= 0.0 {
            return;
        }
        let line = format!(r#"{{"command":["seek",{seconds:.3},"absolute"]}}"#);
        self.inner.send_line(&line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_embed_in_the_window_with_hardware_decode() {
        let args = mpv_args(&PlaybackOptions::default(), 4242, r"\\.\pipe\test");
        assert!(args.iter().any(|a| a == "--wid=4242"), "{args:?}");
        assert!(args.iter().any(|a| a == "--hwdec=auto-safe"), "{args:?}");
        assert!(args.iter().any(|a| a == "--vo=gpu-next"), "{args:?}");
        assert!(args.iter().any(|a| a == "--gpu-api=d3d11"), "{args:?}");
        // Wallpaper memory defaults: no extra hw surfaces, four decode
        // threads, and the lean GPU pipeline.
        assert!(
            args.iter().any(|a| a == "--hwdec-extra-frames=0"),
            "{args:?}"
        );
        assert!(args.iter().any(|a| a == "--vd-lavc-threads=4"), "{args:?}");
        assert!(args.iter().any(|a| a == "--gpu-dumb-mode=yes"), "{args:?}");
        assert!(args.iter().any(|a| a == "--no-config"), "{args:?}");
        assert!(args.iter().any(|a| a == "--loop-file=inf"), "{args:?}");
        assert!(
            args.iter()
                .any(|a| a == r"--input-ipc-server=\\.\pipe\test"),
            "{args:?}"
        );
        // The default is muted: no audio device is opened.
        assert!(args.iter().any(|a| a == "--mute=yes"), "{args:?}");
        assert!(args.iter().any(|a| a == "--no-audio"), "{args:?}");
    }

    #[test]
    fn args_apply_loop_rate_and_volume() {
        let options = PlaybackOptions {
            looping: false,
            muted: false,
            volume: 0.5,
            rate: 1.5,
            ..PlaybackOptions::default()
        };
        let args = mpv_args(&options, 7, r"\\.\pipe\x");
        assert!(args.iter().any(|a| a == "--loop-file=no"), "{args:?}");
        assert!(args.iter().any(|a| a == "--speed=1.5"), "{args:?}");
        assert!(args.iter().any(|a| a == "--volume=50"), "{args:?}");
        assert!(!args.iter().any(|a| a == "--mute=yes"), "{args:?}");
        assert!(!args.iter().any(|a| a == "--no-audio"), "{args:?}");
    }

    #[test]
    fn args_do_not_log_every_info_line() {
        let args = mpv_args(&PlaybackOptions::default(), 1, r"\\.\pipe\x");
        assert!(args.iter().any(|a| a == "--msg-level=all=warn"), "{args:?}");
        assert!(
            !args.iter().any(|a| a == "--msg-level=all=info"),
            "{args:?}"
        );
    }

    #[test]
    fn fit_modes_map_to_mpv_properties() {
        let fill = fit_commands(FitMode::Fill);
        assert!(fill.contains(&["panscan", "1.0"]));
        assert!(fill.contains(&["keepaspect", "yes"]));
        assert!(fill.contains(&["video-unscaled", "no"]));

        let fit = fit_commands(FitMode::Fit);
        assert!(fit.contains(&["panscan", "0.0"]));
        assert!(fit.contains(&["keepaspect", "yes"]));

        let stretch = fit_commands(FitMode::Stretch);
        assert!(stretch.contains(&["keepaspect", "no"]));

        let center = fit_commands(FitMode::Center);
        assert!(center.contains(&["video-unscaled", "yes"]));
    }

    #[test]
    fn pipe_names_are_unique_and_named() {
        let a = unique_pipe_name();
        let b = unique_pipe_name();
        assert!(a.starts_with(r"\\.\pipe\furis-mpv-"), "{a}");
        assert_ne!(a, b);
    }

    #[test]
    fn position_replies_parse_and_other_lines_are_ignored() {
        assert_eq!(
            parse_reply_position(r#"{"data":12.5,"request_id":1,"error":"success"}"#),
            Some(Some(12.5))
        );
        assert_eq!(
            parse_reply_position(r#"{"data":null,"request_id":1,"error":"success"}"#),
            Some(None)
        );
        assert_eq!(
            parse_reply_position(r#"{"request_id":1,"error":"property unavailable"}"#),
            Some(None)
        );
        // Events and plain command replies carry no request_id.
        assert_eq!(
            parse_reply_position(
                r#"{"event":"property-change","id":1,"name":"vo-configured","data":true}"#
            ),
            None
        );
        assert_eq!(parse_reply_position(r#"{"error":"success"}"#), None);
    }
}
