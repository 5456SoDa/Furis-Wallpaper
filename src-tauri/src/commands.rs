//! Tauri commands. IPC calls stay async. Package inspection reads the filesystem
//! on Tauri's blocking pool and returns a small preview, not the wallpaper bytes.

use std::fs;
use std::path::{Path, PathBuf};

use iris_core::{
    MonitorInfo, MonitorTarget, PlaylistStatus, TelemetryReport, WallpaperConfig, WallpaperSource,
    WallpaperStatus,
};
use iris_pkg::{ImageKind, MipContent, Package, Project, Scene, Texture};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::client::DaemonClient;
use crate::supervisor;

const THUMB_EDGE: u32 = 256;
const THUMB_LIMIT: u64 = 32 * 1024 * 1024;
const DOC_LIMIT: u64 = 1024 * 1024;
const LIBRARY_CAP: usize = 400;
const MAX_PROBES_PER_LIST: usize = 24;

/// Daemon status row for the displays grid.
#[derive(Debug, Clone, Serialize)]
pub struct DaemonStatus {
    /// False while the daemon is shutting down.
    pub running: bool,
    /// One row per assigned wallpaper.
    pub wallpapers: Vec<WallpaperStatus>,
}

/// Metadata and a small PNG the inspector can show.
#[derive(Debug, Clone, Serialize)]
pub struct Inspection {
    /// Path the user selected.
    pub path: String,
    /// `package`, `scene`, `image`, `video`, or `directory`.
    pub kind: String,
    /// Title from `project.json`, or the file name.
    pub title: String,
    /// Description from `project.json`.
    pub description: String,
    /// `data:image/png;base64,...` when a preview decoded.
    pub preview_data_url: Option<String>,
}

/// One row in the library browser.
#[derive(Debug, Clone, Serialize)]
pub struct LibraryEntry {
    /// Absolute or user-supplied path.
    pub path: String,
    /// Clean display name (site suffix dropped, see clean_name).
    pub name: String,
    /// `package`, `scene`, `image`, `video`, or `directory`.
    pub kind: String,
    /// `0:32 · 90 MB` style meta line (empty for folders).
    pub meta: String,
}

/// A directory listing for the library view.
#[derive(Debug, Clone, Serialize)]
pub struct LibraryListing {
    /// Directory that was read.
    pub path: String,
    /// Parent directory, when it is distinct.
    pub parent: Option<String>,
    /// Wallpaper-like children.
    pub entries: Vec<LibraryEntry>,
    /// True when the folder held more entries than [`LIBRARY_CAP`].
    pub truncated: bool,
}

fn owned(state: &State<'_, DaemonClient>) -> DaemonClient {
    state.inner().clone()
}

/// Move the parallax pointer, in output pixels.
#[tauri::command]
pub async fn set_pointer_command(
    client: State<'_, DaemonClient>,
    x: f32,
    y: f32,
) -> Result<(), String> {
    owned(&client)
        .set_pointer(x, y)
        .await
        .map_err(|err| err.to_string())
}

/// CPU, memory, network, and battery, as the daemon last sampled them.
#[tauri::command]
pub async fn get_telemetry_command(
    client: State<'_, DaemonClient>,
) -> Result<TelemetryReport, String> {
    owned(&client)
        .get_telemetry()
        .await
        .map_err(|err| err.to_string())
}

/// Connected displays, as the daemon reports them.
#[tauri::command]
pub async fn get_system_monitors(
    client: State<'_, DaemonClient>,
) -> Result<Vec<MonitorInfo>, String> {
    owned(&client)
        .list_monitors()
        .await
        .map_err(|err| err.to_string())
}

/// Running flag and the wallpapers assigned to outputs.
#[tauri::command]
pub async fn get_wallpaper_status(client: State<'_, DaemonClient>) -> Result<DaemonStatus, String> {
    let (running, wallpapers) = owned(&client)
        .get_status()
        .await
        .map_err(|err| err.to_string())?;
    Ok(DaemonStatus {
        running,
        wallpapers,
    })
}

/// Send an apply request. `target` is written onto `config` before the call.
#[tauri::command]
pub async fn apply_wallpaper_command(
    client: State<'_, DaemonClient>,
    target: MonitorTarget,
    config: WallpaperConfig,
) -> Result<(), String> {
    let mut config = config;
    config.source = absolute_source(config.source);
    owned(&client)
        .apply_wallpaper(target, config)
        .await
        .map_err(|err| err.to_string())
}

/// Remove a wallpaper from one target or from every output.
#[tauri::command]
pub async fn clear_wallpaper_command(
    client: State<'_, DaemonClient>,
    target: MonitorTarget,
) -> Result<(), String> {
    owned(&client)
        .clear_wallpaper(target)
        .await
        .map_err(|err| err.to_string())
}

/// Pause or resume one target or every output.
#[tauri::command]
pub async fn set_paused_command(
    client: State<'_, DaemonClient>,
    target: MonitorTarget,
    paused: bool,
) -> Result<(), String> {
    let client = owned(&client);
    let result = if paused {
        client.pause(target).await
    } else {
        client.resume(target).await
    };
    result.map_err(|err| err.to_string())
}

/// Change mute or volume of the playing wallpapers without reloading them.
#[tauri::command]
pub async fn set_audio_command(
    client: State<'_, DaemonClient>,
    target: MonitorTarget,
    muted: Option<bool>,
    volume: Option<f32>,
) -> Result<(), String> {
    let client = owned(&client);
    client
        .set_audio(Some(target), muted, volume)
        .await
        .map_err(|err| err.to_string())
}

/// Replace the daemon rotation list. Paths are made absolute first.
#[tauri::command]
pub async fn set_playlist_command(
    client: State<'_, DaemonClient>,
    target: MonitorTarget,
    items: Vec<WallpaperConfig>,
    interval_secs: u64,
    shuffle: bool,
    enabled: bool,
) -> Result<PlaylistStatus, String> {
    let items = items
        .into_iter()
        .map(|mut config| {
            config.target = target.clone();
            config.source = absolute_source(config.source);
            config
        })
        .collect();
    owned(&client)
        .set_playlist(items, interval_secs, shuffle, enabled)
        .await
        .map_err(|err| err.to_string())
}

/// Advance the daemon playlist now.
#[tauri::command]
pub async fn advance_playlist_command(
    client: State<'_, DaemonClient>,
) -> Result<PlaylistStatus, String> {
    owned(&client)
        .advance_playlist()
        .await
        .map_err(|err| err.to_string())
}

/// Current daemon playlist state.
#[tauri::command]
pub async fn get_playlist_command(
    client: State<'_, DaemonClient>,
) -> Result<PlaylistStatus, String> {
    owned(&client)
        .get_playlist()
        .await
        .map_err(|err| err.to_string())
}

/// Read a `.pkg`, scene folder, or image and return metadata plus a thumbnail.
///
/// Archive bytes stay in this process. `Package::open` is the package reader.
#[tauri::command]
pub async fn inspect_wallpaper_package(path: String) -> Result<Inspection, String> {
    tokio::task::spawn_blocking(move || inspect_path(Path::new(&path)))
        .await
        .map_err(|err| format!("inspect task failed: {err}"))?
}

/// List wallpaper files and scene folders in one directory.
#[tauri::command]
pub async fn list_library(path: String) -> Result<LibraryListing, String> {
    tokio::task::spawn_blocking(move || list_path(Path::new(&path)))
        .await
        .map_err(|err| format!("list task failed: {err}"))?
}

/// One small preview for a library card. Missing when the file is not an image or is too large.
#[derive(Debug, Clone, Serialize)]
pub struct LibraryThumb {
    /// Absolute path that was requested.
    pub path: String,
    /// PNG data URL at most 256 px on the long edge.
    pub preview_data_url: Option<String>,
}

/// Decode library images one at a time into small previews.
///
/// Full-size wallpapers are not sent to the window. Files over 24 MiB, and
/// decodes that would allocate more than 32 MiB, stay as a plain card.
#[tauri::command]
pub async fn library_thumbnails(paths: Vec<String>) -> Vec<LibraryThumb> {
    const BATCH: usize = 48;
    const FILE_CAP: u64 = 24 * 1024 * 1024;
    tokio::task::spawn_blocking(move || {
        let paths: Vec<String> = paths.into_iter().take(BATCH).collect();
        // Prune once per batch, not once per video.
        prune_thumb_cache(&thumb_cache_dir(), std::time::SystemTime::now());
        // A few workers keep the grid responsive while bounding how many
        // ffmpeg children can run at once.
        let workers = 4.min(paths.len());
        let next = std::sync::atomic::AtomicUsize::new(0);
        let results = std::sync::Mutex::new(vec![None; paths.len()]);
        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    loop {
                        let index = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(path) = paths.get(index) else {
                            break;
                        };
                        let preview = thumb_for(Path::new(path), FILE_CAP);
                        if let Ok(mut rows) = results.lock() {
                            rows[index] = preview;
                        }
                    }
                });
            }
        });
        let previews = results.into_inner().unwrap_or_default();
        paths
            .into_iter()
            .zip(previews)
            .map(|(path, preview_data_url)| LibraryThumb {
                path,
                preview_data_url,
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

fn thumb_for(path: &Path, file_cap: u64) -> Option<String> {
    match file_kind(path) {
        Some("image") => {
            let meta = fs::symlink_metadata(path).ok()?;
            if !meta.file_type().is_file() || meta.len() > file_cap {
                return None;
            }
            let image = decode_capped(path)?;
            encode_data_url(&image)
        }
        Some("video") => video_thumb_data_url(path),
        _ => None,
    }
}

fn thumb_cache_dir() -> PathBuf {
    let dir = crate::store::data_dir().join("thumbs");
    let _ = fs::create_dir_all(&dir);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    }
    dir
}

fn thumb_cache_file(path: &Path, mtime_secs: u64) -> PathBuf {
    let hash = hex::encode(&Sha256::digest(path.to_string_lossy().as_bytes())[..8]);
    thumb_cache_dir().join(format!("{hash}-{mtime_secs}.png"))
}

fn prune_thumb_cache(dir: &Path, now: std::time::SystemTime) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("png") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified) {
            if age > std::time::Duration::from_secs(30 * 24 * 60 * 60) {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

/// One frame from a video via ffmpeg, cached in the app data thumbs dir.
/// Null when ffmpeg is missing, times out, or the file does not decode.
fn video_thumb_data_url(path: &Path) -> Option<String> {
    const FFMPEG_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.file_type().is_file() {
        return None;
    }
    let stamp = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())?;
    let out = thumb_cache_file(path, stamp);
    if !out.is_file() {
        // Write to a per-call temp file and rename, so two workers racing on
        // the same video cannot interleave into one corrupt cache file. The
        // name keeps a `.png` extension: ffmpeg picks the output format from it.
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let seq = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let stem = out
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("thumb.png");
        let tmp = out.with_file_name(format!("{stem}.{}-{seq}.tmp.png", std::process::id()));
        let mut cmd = std::process::Command::new("ffmpeg");
        cmd.args(["-y", "-v", "error", "-ss", "1", "-i"])
            .arg(path)
            .args(["-frames:v", "1", "-vf", "scale=384:-2"])
            .arg(&tmp)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        // Another worker may win the race for the same cache file. A failed
        // rename is fine when the destination now exists.
        if run_with_timeout(&mut cmd, FFMPEG_TIMEOUT) {
            if fs::rename(&tmp, &out).is_err() {
                let _ = fs::remove_file(&tmp);
            }
        } else {
            let _ = fs::remove_file(&tmp);
        }
        if !out.is_file() {
            return None;
        }
    }
    let bytes = fs::read(&out).ok()?;
    if bytes.len() as u64 > THUMB_LIMIT {
        return None;
    }
    let image = decode_preview_bytes("thumb.png", &bytes)?;
    encode_data_url(&image)
}

/// Run a child to completion but never longer than `timeout`. A hung ffmpeg
/// (a network path, a broken codec) would otherwise pin a blocking worker.
fn run_with_timeout(cmd: &mut std::process::Command, timeout: std::time::Duration) -> bool {
    use std::time::Instant;

    let Ok(mut child) = cmd.spawn() else {
        return false;
    };
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

/// Clean title: stem only, `-`/`_` become spaces, a trailing download-site
/// word (`-wallsflow-com` style) is dropped, Latin words are title-cased.
/// Ported from the Slint build (app/src/library.rs).
pub fn clean_name(raw: &str) -> String {
    let stem = Path::new(raw)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(raw);
    let words: Vec<&str> = stem
        .split(|c| c == '-' || c == '_')
        .filter(|w| !w.is_empty())
        .collect();
    let site_words = ["com", "net", "org", "io", "gg", "xyz", "me"];
    let suffix_site = words.len() >= 3
        && words
            .last()
            .map(|w| site_words.contains(&w.to_ascii_lowercase().as_str()))
            .unwrap_or(false)
        && words
            .get(words.len() - 2)
            .map(|w| (2..=12).contains(&w.chars().count()))
            .unwrap_or(false);
    let keep = if suffix_site {
        &words[..words.len() - 2]
    } else {
        &words[..]
    };
    if keep.is_empty() {
        return "Wallpaper".to_owned();
    }
    let mut out = String::new();
    for (i, w) in keep.iter().enumerate() {
        if i > 0 {
            out.push(' ');
        }
        let mut chars = w.chars();
        match chars.next() {
            Some(first) => {
                out.extend(first.to_uppercase());
                out.push_str(chars.as_str());
            }
            None => {}
        }
    }
    out
}

/// Card meta line: `0:32 · 90 MB` for videos (duration cached by path and
/// mtime; probes run only when allowed, up to 24 per listing),
/// `Image · 2 MB` style for others. Ported from the Slint build.
pub fn meta_line(path: &Path, kind: &str, allow_probe: bool) -> String {
    if kind == "directory" {
        return String::new();
    }
    let mtime_secs = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let size_text = if size >= 1024 * 1024 {
        format!("{:.0} MB", size as f64 / 1048576.0)
    } else if size >= 1024 {
        format!("{:.0} KB", size as f64 / 1024.0)
    } else {
        String::new()
    };
    let label = kind_label(kind);
    if kind == "video" {
        let mut parts: Vec<String> = Vec::new();
        if let Some(d) = probe_duration_cached(path, mtime_secs, allow_probe) {
            parts.push(format!("{}:{:02}", d / 60, d % 60));
        }
        if !size_text.is_empty() {
            parts.push(size_text);
        }
        if parts.is_empty() {
            label.to_owned()
        } else {
            parts.join(" · ")
        }
    } else if size_text.is_empty() {
        label.to_owned()
    } else {
        format!("{label} · {size_text}")
    }
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "video" => "Video",
        "image" => "Image",
        "package" => "Package",
        "scene" => "Scene",
        _ => "Folder",
    }
}

fn duration_key(path: &Path, mtime_secs: u64) -> String {
    format!("{}@{mtime_secs}", path.display())
}

fn probe_duration_cached(path: &Path, mtime_secs: u64, allow_probe: bool) -> Option<u64> {
    static CACHE: std::sync::OnceLock<
        std::sync::Mutex<std::collections::HashMap<String, Option<u64>>>,
    > = std::sync::OnceLock::new();
    let cache = CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
    let key = duration_key(path, mtime_secs);
    if let Ok(map) = cache.lock() {
        if let Some(hit) = map.get(&key) {
            return *hit;
        }
    }
    if !allow_probe || !path.is_file() {
        return None;
    }
    let value = probe_duration_secs(path);
    if let Ok(mut map) = cache.lock() {
        map.insert(key, value);
    }
    value
}

fn probe_duration_secs(path: &Path) -> Option<u64> {
    let mut cmd = std::process::Command::new("ffprobe");
    cmd.args([
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
    ])
    .arg(path)
    .stdout(std::process::Stdio::piped())
    .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = output_with_timeout(&mut cmd, std::time::Duration::from_secs(5))?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.trim().parse::<f64>().ok().map(|d| d.max(0.0) as u64)
}

/// Run a command with piped stdout and wait no longer than `timeout`.
///
/// `Command::output` has no deadline: a hung child (malformed media, a dead
/// network share) would pin a blocking-pool thread forever.
fn output_with_timeout(
    cmd: &mut std::process::Command,
    timeout: std::time::Duration,
) -> Option<std::process::Output> {
    use std::time::Instant;

    let mut child = cmd.spawn().ok()?;
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            // The pipes are drained by wait_with_output after the exit.
            Ok(Some(_)) => return child.wait_with_output().ok(),
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// Limits for every preview decode: 32 MiB of decoder allocations and a
/// 16384x16384 dimension ceiling. A tiny file whose header claims a giant
/// canvas (a decompression bomb) fails here instead of eating the
/// manager's memory; the 32 MiB file-size check alone cannot stop that.
fn preview_limits() -> image::Limits {
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(32 * 1024 * 1024);
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    limits
}

fn decode_capped(path: &Path) -> Option<image::DynamicImage> {
    let mut reader = image::ImageReader::open(path).ok()?;
    reader = reader.with_guessed_format().ok()?;
    reader.limits(preview_limits());
    reader.decode().ok()
}

/// Allow the asset protocol to read one folder the user picked (or one
/// file). The static scope in tauri.conf.json covers Pictures and Video;
/// a folder elsewhere (an external drive, a custom downloads pile) is
/// added here, only for the path the user actually opened in the library,
/// and only when it exists. Nothing outside the chosen folder is exposed.
#[tauri::command]
pub fn allow_media_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri::Manager;
    let candidate = PathBuf::from(path.trim());
    if candidate.as_os_str().is_empty() {
        return Err("path is empty".to_owned());
    }
    let resolved = fs::canonicalize(&candidate).unwrap_or(candidate);
    if resolved.is_dir() {
        // Remember for the next startup's static-ish allow.
        let saved = saved_library_file();
        if let Some(parent) = saved.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(saved, resolved.display().to_string());
    }
    let scope = app.asset_protocol_scope();
    if resolved.is_dir() {
        scope
            .allow_directory(&resolved, true)
            .map_err(|err| format!("asset scope: {err}"))?;
    } else if resolved.is_file() {
        scope
            .allow_file(&resolved)
            .map_err(|err| format!("asset scope: {err}"))?;
    }
    Ok(())
}

/// At startup, allow the saved library folder (if any) under the asset
/// protocol. Best-effort: a missing folder is simply not allowed yet.
pub(crate) fn allow_saved_library(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Some(path) = saved_library_candidate() else {
        return;
    };
    if !fs::symlink_metadata(&path)
        .map(|meta| meta.file_type().is_dir())
        .unwrap_or(false)
    {
        return;
    }
    let resolved = fs::canonicalize(&path).unwrap_or(path);
    if resolved.is_dir() {
        let _ = app.asset_protocol_scope().allow_directory(&resolved, true);
    }
}

fn saved_library_candidate() -> Option<PathBuf> {
    let raw = fs::read_to_string(saved_library_file()).ok()?;
    let path = raw.trim();
    if path.is_empty() {
        None
    } else {
        Some(PathBuf::from(path))
    }
}

fn saved_library_file() -> PathBuf {
    // The manager stores settings in webview localStorage; this file lives
    // under the shared data dir and is only a startup hint written by
    // allow_media_path when a folder is picked. Missing file = no hint,
    // which is the common first run.
    crate::store::data_dir().join("library-folder.txt")
}

fn pick_library_dir(home: &Path) -> PathBuf {
    let candidates = [
        home.join("Wallpaper"),
        home.join("Pictures").join("Furis"),
        home.join("Pictures").join("Lumora"),
        home.join("Pictures").join("Iris"),
        home.join("Pictures"),
    ];
    for candidate in &candidates {
        if candidate.is_dir() {
            return candidate.clone();
        }
    }
    home.to_path_buf()
}

/// Folder the library should open when the user has not chosen one.
#[tauri::command]
pub fn default_library_path() -> String {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);
    match home {
        Some(home) => pick_library_dir(&home).display().to_string(),
        None => String::new(),
    }
}

/// Ping the daemon and spawn it when the socket is down.
///
/// While Safe Mode is active the manager must not start the daemon again, so
/// a restart after a crash loop stays quiet until the user presses "Try again".
#[tauri::command]
pub async fn ensure_daemon(
    safe_mode: State<'_, crate::SafeMode>,
    client: State<'_, DaemonClient>,
) -> Result<(), String> {
    if safe_mode.0.load(std::sync::atomic::Ordering::SeqCst) {
        return Ok(());
    }
    supervisor::ensure_running(&owned(&client))
        .await
        .map_err(|err| err.to_string())
}

/// Ask a running `furis-daemon` instance to shut down cleanly.
#[tauri::command]
pub async fn shutdown_daemon(client: State<'_, DaemonClient>) -> Result<(), String> {
    owned(&client)
        .shutdown_daemon()
        .await
        .map_err(|err| err.to_string())
}

fn absolute_source(source: WallpaperSource) -> WallpaperSource {
    match source {
        WallpaperSource::Package { path } => WallpaperSource::Package {
            path: canonical(path),
        },
        WallpaperSource::Video { path } => WallpaperSource::Video {
            path: canonical(path),
        },
        WallpaperSource::Image { path } => WallpaperSource::Image {
            path: canonical(path),
        },
        WallpaperSource::SceneDirectory { path } => WallpaperSource::SceneDirectory {
            path: canonical(path),
        },
        other => other,
    }
}

fn canonical(path: PathBuf) -> PathBuf {
    fs::canonicalize(&path).unwrap_or(path)
}

pub(crate) fn inspect_path(path: &Path) -> Result<Inspection, String> {
    if path.as_os_str().is_empty() {
        return Err("path is empty".to_owned());
    }
    let meta = fs::symlink_metadata(path).map_err(|err| format!("{}: {err}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("{} is a symlink", path.display()));
    }
    if meta.is_dir() {
        return inspect_directory(path);
    }
    if !meta.is_file() {
        return Err(format!("{} is not a file", path.display()));
    }
    match extension(path).as_deref() {
        Some("mp4" | "webm" | "mkv" | "mov" | "m4v" | "avi") => Ok(video_inspection(path)),
        Some("pkg") => inspect_package(path),
        Some("png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "tif" | "tiff" | "ico") => {
            inspect_image(path, meta.len())
        }
        _ => Err(format!(
            "{} is not a .pkg, scene folder, video, or a supported image ({})",
            path.display(),
            IMAGE_EXTENSIONS
        )),
    }
}

fn inspect_directory(path: &Path) -> Result<Inspection, String> {
    let Some(project_path) = find_project_file(path)? else {
        return Ok(Inspection {
            path: path.display().to_string(),
            kind: "directory".to_owned(),
            title: file_title(path),
            description: "Folder".to_owned(),
            preview_data_url: None,
        });
    };
    let root = project_path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| path.to_path_buf());
    let bytes = read_limited(&project_path, DOC_LIMIT)?;
    let project = Project::parse(&bytes).map_err(|err| err.to_string())?;
    let preview = project
        .preview
        .as_deref()
        .and_then(|relative| preview_file(&root, relative));
    Ok(Inspection {
        path: path.display().to_string(),
        kind: "scene".to_owned(),
        title: project.title.clone().unwrap_or_else(|| file_title(path)),
        description: clip(project.description.as_deref().unwrap_or("")),
        preview_data_url: preview,
    })
}

fn inspect_package(path: &Path) -> Result<Inspection, String> {
    let package = Package::open(path).map_err(|err| err.to_string())?;
    let project = Project::from_package(&package).map_err(|err| err.to_string())?;
    let title = project
        .as_ref()
        .and_then(|item| item.title.clone())
        .unwrap_or_else(|| file_title(path));
    let description = project
        .as_ref()
        .and_then(|item| item.description.clone())
        .unwrap_or_default();
    let preview = thumbnail_from_package(&package, project.as_ref());
    Ok(Inspection {
        path: path.display().to_string(),
        kind: "package".to_owned(),
        title,
        description: clip(&description),
        preview_data_url: preview,
    })
}

fn inspect_image(path: &Path, len: u64) -> Result<Inspection, String> {
    let preview = if len > THUMB_LIMIT {
        None
    } else {
        decode_file(path).and_then(|image| encode_data_url(&image))
    };
    if preview.is_none() && len <= THUMB_LIMIT {
        return Err(format!("{} could not be decoded", path.display()));
    }
    let description = if len > THUMB_LIMIT {
        "The image is larger than 32 MiB, so the inspector skipped the thumbnail."
    } else {
        "Image"
    };
    Ok(Inspection {
        path: path.display().to_string(),
        kind: "image".to_owned(),
        title: clean_name(&file_name(path)),
        description: description.to_owned(),
        preview_data_url: preview,
    })
}

fn video_inspection(path: &Path) -> Inspection {
    Inspection {
        path: path.display().to_string(),
        kind: "video".to_owned(),
        title: clean_name(&file_name(path)),
        description: "Video wallpaper.".to_owned(),
        preview_data_url: video_thumb_data_url(path),
    }
}

fn thumbnail_from_package(package: &Package, project: Option<&Project>) -> Option<String> {
    if let Some(project) = project {
        if let Some(preview) = project.preview.as_deref() {
            if let Some(url) = package_entry_thumbnail(package, preview) {
                return Some(url);
            }
        }
    }
    if let Ok(Some(scene)) = Scene::from_package(package) {
        for object in scene.objects.iter().take(8) {
            if let Some(image) = object.image.as_deref() {
                if let Some(url) = package_entry_thumbnail(package, image) {
                    return Some(url);
                }
            }
        }
    }
    for name in [
        "preview.png",
        "preview.jpg",
        "preview.jpeg",
        "preview.gif",
        "preview.bmp",
    ] {
        if let Some(url) = package_entry_thumbnail(package, name) {
            return Some(url);
        }
    }
    None
}

fn package_entry_thumbnail(package: &Package, path: &str) -> Option<String> {
    let bytes = lookup_entry(package, path)?;
    if bytes.len() as u64 > THUMB_LIMIT {
        return None;
    }
    let image = decode_preview_bytes(path, bytes)?;
    encode_data_url(&image)
}

fn lookup_entry<'a>(package: &'a Package, path: &str) -> Option<&'a [u8]> {
    if let Some(bytes) = package.get(path) {
        return Some(bytes);
    }
    let suffix = path.replace('\\', "/");
    let suffix = suffix.trim_start_matches('/');
    if suffix.is_empty() || suffix.contains("..") {
        return None;
    }
    package
        .entries()
        .iter()
        .find(|entry| entry.path == suffix || entry.path.ends_with(&format!("/{suffix}")))
        .map(|entry| entry.bytes.as_slice())
}

fn preview_file(root: &Path, relative: &str) -> Option<String> {
    let relative = safe_relative(relative)?;
    // Resolve both sides: a symlinked subdirectory inside the scene root
    // must not let project.json read a file outside it.
    let root = root.canonicalize().ok()?;
    let path = root.join(&relative).canonicalize().ok()?;
    if !path.starts_with(&root) {
        return None;
    }
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > THUMB_LIMIT {
        return None;
    }
    let image = decode_file(&path).or_else(|| {
        let bytes = fs::read(&path).ok()?;
        decode_preview_bytes(&relative, &bytes)
    })?;
    encode_data_url(&image)
}

fn decode_file(path: &Path) -> Option<image::DynamicImage> {
    decode_capped(path)
}

fn decode_preview_bytes(name: &str, bytes: &[u8]) -> Option<image::DynamicImage> {
    if bytes.len() as u64 > THUMB_LIMIT {
        return None;
    }
    let extension = name.rsplit('.').next().map(|ext| ext.to_ascii_lowercase());
    if extension.as_deref() == Some("tex") || bytes.starts_with(b"TEXV") {
        decode_tex(bytes)
    } else {
        let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
            .with_guessed_format()
            .ok()?;
        reader.limits(preview_limits());
        reader.decode().ok()
    }
}

fn decode_tex(bytes: &[u8]) -> Option<image::DynamicImage> {
    let texture = Texture::parse(bytes).ok()?;
    match texture.primary().ok()? {
        MipContent::Image(rgba) => {
            if rgba.width == 0 || rgba.height == 0 || rgba.width > 8192 || rgba.height > 8192 {
                return None;
            }
            let buffer = image::RgbaImage::from_raw(rgba.width, rgba.height, rgba.pixels)?;
            Some(image::DynamicImage::ImageRgba8(buffer))
        }
        MipContent::Encoded { kind, bytes } => match kind {
            ImageKind::Png | ImageKind::Jpeg | ImageKind::Gif | ImageKind::Bmp => {
                // Same decoder limits as every other preview path: a tiny
                // encoded file can claim a giant canvas.
                let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
                    .with_guessed_format()
                    .ok()?;
                reader.limits(preview_limits());
                reader.decode().ok()
            }
            ImageKind::Tiff | ImageKind::Mp4 | ImageKind::Unknown | ImageKind::Other(_) => None,
        },
        MipContent::Video { .. } => None,
    }
}

fn encode_data_url(image: &image::DynamicImage) -> Option<String> {
    if image.width() == 0 || image.height() == 0 || image.width() > 8192 || image.height() > 8192 {
        return None;
    }
    let (width, height) = fitted(image.width(), image.height(), THUMB_EDGE);
    let scaled = if width == image.width() && height == image.height() {
        None
    } else {
        Some(image.resize(width, height, image::imageops::FilterType::Triangle))
    };
    let image = scaled.as_ref().unwrap_or(image);
    let mut cursor = std::io::Cursor::new(Vec::new());
    image.write_to(&mut cursor, image::ImageFormat::Png).ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        base64_encode(cursor.get_ref())
    ))
}

fn fitted(width: u32, height: u32, edge: u32) -> (u32, u32) {
    let width = width.max(1);
    let height = height.max(1);
    let longest = width.max(height);
    if longest <= edge {
        return (width, height);
    }
    let width = u32::try_from(u64::from(width) * u64::from(edge) / u64::from(longest))
        .unwrap_or(1)
        .max(1);
    let height = u32::try_from(u64::from(height) * u64::from(edge) / u64::from(longest))
        .unwrap_or(1)
        .max(1);
    (width, height)
}

fn find_project_file(dir: &Path) -> Result<Option<PathBuf>, String> {
    let root = dir.join("project.json");
    if is_regular_file(&root) {
        return Ok(Some(root));
    }
    let mut found = Vec::new();
    let entries = fs::read_dir(dir).map_err(|err| format!("{}: {err}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|err| err.to_string())?;
        let file_type = entry.file_type().map_err(|err| err.to_string())?;
        if file_type.is_symlink() || !file_type.is_dir() {
            continue;
        }
        let candidate = entry.path().join("project.json");
        if is_regular_file(&candidate) {
            found.push(candidate);
        }
    }
    found.sort();
    Ok(found.into_iter().next())
}

fn list_path(path: &Path) -> Result<LibraryListing, String> {
    if path.as_os_str().is_empty() {
        return Err("path is empty".to_owned());
    }
    let meta = fs::symlink_metadata(path).map_err(|err| format!("{}: {err}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("{} is a symlink", path.display()));
    }
    if meta.is_file() {
        let kind = file_kind(path);
        return Ok(LibraryListing {
            path: path.display().to_string(),
            parent: parent_dir(path),
            entries: match kind {
                Some(kind) => vec![LibraryEntry {
                    path: path.display().to_string(),
                    name: clean_name(&file_name(path)),
                    kind: kind.to_owned(),
                    meta: meta_line(path, kind, true),
                }],
                None => Vec::new(),
            },
            truncated: false,
        });
    }
    if !meta.is_dir() {
        return Err(format!("{} is not a directory", path.display()));
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    let mut probe_index = 0usize;
    let read = fs::read_dir(path).map_err(|err| format!("{}: {err}", path.display()))?;
    for entry in read {
        if entries.len() >= LIBRARY_CAP {
            truncated = true;
            break;
        }
        let Ok(entry) = entry else {
            continue;
        };
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let child = entry.path();
        let kind = if file_type.is_dir() {
            if is_regular_file(&child.join("project.json")) {
                "scene"
            } else {
                "directory"
            }
        } else if file_type.is_file() {
            match file_kind(&child) {
                Some(kind) => kind,
                None => continue,
            }
        } else {
            continue;
        };
        entries.push(LibraryEntry {
            path: child.display().to_string(),
            name: clean_name(&name),
            kind: kind.to_owned(),
            meta: meta_line(&child, kind, probe_index < MAX_PROBES_PER_LIST),
        });
        probe_index += 1;
    }
    entries.sort_by(|left, right| {
        left.name
            .to_ascii_lowercase()
            .cmp(&right.name.to_ascii_lowercase())
    });
    Ok(LibraryListing {
        path: path.display().to_string(),
        parent: parent_dir(path),
        entries,
        truncated,
    })
}

/// Image extensions the library lists, for the error message.
const IMAGE_EXTENSIONS: &str = "png, jpg, jpeg, gif, bmp, webp, tif, tiff, ico";

fn file_kind(path: &Path) -> Option<&'static str> {
    match extension(path).as_deref() {
        Some("pkg") => Some("package"),
        Some("png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "tif" | "tiff" | "ico") => {
            Some("image")
        }
        Some("mp4" | "webm" | "mkv" | "mov" | "m4v" | "avi") => Some("video"),
        _ => None,
    }
}

fn parent_dir(path: &Path) -> Option<String> {
    let parent = path.parent()?;
    if parent.as_os_str().is_empty() || parent == path {
        None
    } else {
        Some(parent.display().to_string())
    }
}

fn is_regular_file(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .map(|meta| meta.file_type().is_file())
        .unwrap_or(false)
}

fn read_limited(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path).map_err(|err| format!("{}: {err}", path.display()))?;
    if !meta.file_type().is_file() {
        return Err(format!("{} is not a file", path.display()));
    }
    if meta.len() > limit {
        return Err(format!("{} exceeds {limit} bytes", path.display()));
    }
    fs::read(path).map_err(|err| format!("{}: {err}", path.display()))
}

fn extension(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
}

fn file_title(path: &Path) -> String {
    path.file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Wallpaper")
        .to_owned()
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("wallpaper")
        .to_owned()
}

fn safe_relative(raw: &str) -> Option<String> {
    let normalized = raw.replace('\\', "/");
    if normalized.starts_with('/') || normalized.contains(':') {
        return None;
    }
    let mut parts = Vec::new();
    for part in normalized.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return None;
        }
        parts.push(part);
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn clip(text: &str) -> String {
    let mut chars = text.chars();
    let clipped: String = chars.by_ref().take(2000).collect();
    if chars.next().is_some() {
        format!("{clipped}…")
    } else {
        clipped
    }
}

pub(crate) fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    let mut index = 0;
    while index + 3 <= bytes.len() {
        let chunk = (u32::from(bytes[index]) << 16)
            | (u32::from(bytes[index + 1]) << 8)
            | u32::from(bytes[index + 2]);
        out.push(TABLE[((chunk >> 18) & 63) as usize] as char);
        out.push(TABLE[((chunk >> 12) & 63) as usize] as char);
        out.push(TABLE[((chunk >> 6) & 63) as usize] as char);
        out.push(TABLE[(chunk & 63) as usize] as char);
        index += 3;
    }
    let rest = bytes.len() - index;
    if rest == 1 {
        let chunk = u32::from(bytes[index]) << 16;
        out.push(TABLE[((chunk >> 18) & 63) as usize] as char);
        out.push(TABLE[((chunk >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rest == 2 {
        let chunk = (u32::from(bytes[index]) << 16) | (u32::from(bytes[index + 1]) << 8);
        out.push(TABLE[((chunk >> 18) & 63) as usize] as char);
        out.push(TABLE[((chunk >> 12) & 63) as usize] as char);
        out.push(TABLE[((chunk >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

#[cfg(windows)]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const RUN_VALUE: &str = "LumoraDaemon";
#[cfg(windows)]
const LEGACY_RUN_VALUE: &str = "IrisDaemon";

/// Path of the engine binary that sits next to the manager.
#[cfg(windows)]
fn daemon_beside_manager() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|err| err.to_string())?;
    let dir = exe
        .parent()
        .ok_or_else(|| format!("{} has no parent directory", exe.display()))?;
    let path = dir.join("furis-daemon.exe");
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!("furis-daemon is not next to {}", exe.display()))
    }
}

/// Run `reg` without a console window. True when the command succeeded.
#[cfg(windows)]
fn reg(args: &[&str]) -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|err| format!("reg: {err}"))?;
    Ok(output.status.success())
}

#[cfg(windows)]
fn autostart_enabled() -> bool {
    reg(&["query", RUN_KEY, "/v", RUN_VALUE]).unwrap_or(false)
        || reg(&["query", RUN_KEY, "/v", LEGACY_RUN_VALUE]).unwrap_or(false)
}

/// The Run value text, when present. Used to spot a stale path after an
/// upgrade moves the install (for example 0.1.0 MSI in Program Files to
/// 0.1.1 NSIS in LocalAppData). The daemon file there is gone.
#[cfg(windows)]
fn autostart_command_named(value_name: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("reg")
        .args(["query", RUN_KEY, "/v", value_name])
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        // Lines look like:    LumoraDaemon REG_SZ    "C:\\path\\furis-daemon.exe"
        // The header line of `reg query` has only a key and no value; skip it
        // instead of giving up on the whole output.
        let Some(_name) = parts.next() else {
            continue;
        };
        let Some(kind) = parts.next() else {
            continue;
        };
        if !kind.eq_ignore_ascii_case("REG_SZ") {
            continue;
        }
        let _ = parts.next();
        // The value is everything after the REG_SZ token.
        let Some(after) = line.splitn(2, "REG_SZ").nth(1) else {
            continue;
        };
        let value = after.trim().trim_matches('"').to_owned();
        if !value.is_empty() {
            return Some(value);
        }
    }
    None
}

/// Point sign-in start at the daemon next to this manager, when the saved
/// entry points somewhere else or to a file that no longer exists.
/// Runs on every launch. A user who turned sign-in start off keeps it off:
/// no entry means no fix.
#[cfg(windows)]
pub(crate) fn ensure_autostart_current() {
    let Ok(expected) = daemon_beside_manager() else {
        return;
    };
    let expected_text = expected.display().to_string();
    let current = autostart_command_named(RUN_VALUE);
    let legacy = autostart_command_named(LEGACY_RUN_VALUE);
    if current.is_none() && legacy.is_none() {
        // Sign-in start is off. Keep it off.
        return;
    }
    let already_current = current
        .as_deref()
        .map(|text| text.eq_ignore_ascii_case(&expected_text))
        .unwrap_or(false)
        && expected.is_file();
    if already_current {
        if legacy.is_some() {
            let _ = reg(&["delete", RUN_KEY, "/v", LEGACY_RUN_VALUE, "/f"]);
        }
        return;
    }
    match autostart_write(true) {
        Ok(()) => {
            let _ = reg(&["delete", RUN_KEY, "/v", LEGACY_RUN_VALUE, "/f"]);
            tracing::info!("sign-in start now points at {expected_text}");
        }
        Err(err) => tracing::warn!("sign-in start fix: {err}"),
    }
}

#[cfg(windows)]
fn autostart_write(enabled: bool) -> Result<(), String> {
    if enabled {
        let path = daemon_beside_manager()?;
        let command = format!("\"{}\"", path.display());
        let added = reg(&[
            "add", RUN_KEY, "/v", RUN_VALUE, "/t", "REG_SZ", "/d", &command, "/f",
        ])?;
        if added {
            Ok(())
        } else {
            Err("reg add failed".to_owned())
        }
    } else {
        // Removing a value that is not there is not an error.
        let _ = reg(&["delete", RUN_KEY, "/v", RUN_VALUE, "/f"])?;
        let _ = reg(&["delete", RUN_KEY, "/v", LEGACY_RUN_VALUE, "/f"])?;
        Ok(())
    }
}

#[cfg(not(windows))]
fn autostart_enabled() -> bool {
    false
}

#[cfg(not(windows))]
fn autostart_write(_enabled: bool) -> Result<(), String> {
    Err("sign-in start is only supported on Windows".to_owned())
}

/// Marker that the first-run sign-in entry was handled.
#[cfg(windows)]
fn autostart_marker() -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    Some(
        PathBuf::from(base)
            .join("iris")
            .join("state")
            .join("autostart-initialized"),
    )
}

/// First run only: put the engine in the user's sign-in list so the last
/// wallpaper comes back after a restart. The Settings switch turns it off later
/// and the marker stops this function from adding it again.
#[cfg(windows)]
pub(crate) fn ensure_autostart_once() {
    let Some(marker) = autostart_marker() else {
        return;
    };
    if marker.is_file() {
        return;
    }
    if !autostart_enabled() {
        if let Err(err) = autostart_write(true) {
            // Leave the marker out, so the next launch tries again.
            tracing::warn!("sign-in start: {err}");
            return;
        }
        tracing::info!("added the engine to the sign-in list");
    }
    if let Some(parent) = marker.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Err(err) = fs::write(&marker, b"done\n") {
        tracing::warn!("sign-in marker: {err}");
    }
}

/// Sign-in start is a Windows feature.
#[cfg(not(windows))]
pub(crate) fn ensure_autostart_current() {}

#[cfg(not(windows))]
pub(crate) fn ensure_autostart_once() {}

/// True when the engine starts with the user's session.
#[tauri::command]
pub async fn autostart_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(autostart_enabled)
        .await
        .map_err(|err| format!("autostart task failed: {err}"))
}

/// Add or remove the engine from the user's sign-in list.
#[tauri::command]
pub async fn set_autostart(enabled: bool) -> Result<(), String> {
    tokio::task::spawn_blocking(move || autostart_write(enabled))
        .await
        .map_err(|err| format!("autostart task failed: {err}"))?
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::*;

    fn scratch(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path =
            std::env::temp_dir().join(format!("iris-ui-{label}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&path).expect("scratch dir");
        path
    }

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"hi"), "aGk=");
    }

    #[test]
    fn inspect_png_returns_a_preview() {
        let dir = scratch("png");
        let path = dir.join("dot.png");
        let image = image::RgbaImage::from_pixel(2, 2, image::Rgba([10, 20, 30, 255]));
        image.save(&path).expect("write png");
        let inspection = inspect_path(&path).expect("inspect");
        assert_eq!(inspection.kind, "image");
        assert_eq!(inspection.title, "Dot");
        let preview = inspection.preview_data_url.expect("preview");
        assert!(preview.starts_with("data:image/png;base64,"), "{preview}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn inspect_scene_directory_reads_project_json() {
        let dir = scratch("scene");
        let image = image::RgbaImage::from_pixel(1, 1, image::Rgba([1, 2, 3, 255]));
        image.save(dir.join("preview.png")).expect("preview");
        fs::write(
            dir.join("project.json"),
            r#"{"title":"Night","description":"A dark shore","preview":"preview.png"}"#,
        )
        .expect("project");
        let inspection = inspect_path(&dir).expect("inspect");
        assert_eq!(inspection.kind, "scene");
        assert_eq!(inspection.title, "Night");
        assert_eq!(inspection.description, "A dark shore");
        assert!(inspection.preview_data_url.is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn invalid_project_json_is_an_error() {
        let dir = scratch("bad-scene");
        fs::write(dir.join("project.json"), r#"{"title":1}"#).expect("project");
        let error = inspect_path(&dir).expect_err("bad title");
        assert!(error.contains("title"), "{error}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn video_file_is_named_without_a_thumbnail() {
        let dir = scratch("video");
        let path = dir.join("clip.mp4");
        fs::write(&path, b"not a video").expect("video");
        let inspection = inspect_path(&path).expect("inspect");
        assert_eq!(inspection.kind, "video");
        assert!(inspection.preview_data_url.is_none());
        assert_eq!(inspection.description, "Video wallpaper.");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn giant_header_image_is_refused_by_the_decode_limits() {
        // PNG IHDR claiming 60000x60000: decode must fail fast, not allocate.
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
        let mut chunk = |kind: &[u8; 4], data: &[u8]| {
            png.extend_from_slice(&(data.len() as u32).to_be_bytes());
            png.extend_from_slice(kind);
            png.extend_from_slice(data);
            // CRC not verified before IHDR limits: zero is fine here.
            png.extend_from_slice(&[0, 0, 0, 0]);
        };
        let mut ihdr = Vec::new();
        ihdr.extend_from_slice(&60000u32.to_be_bytes());
        ihdr.extend_from_slice(&60000u32.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8-bit RGBA
        chunk(b"IHDR", &ihdr);
        assert!(decode_preview_bytes("bomb.png", &png).is_none());
        let limits = preview_limits();
        assert_eq!(limits.max_alloc, Some(32 * 1024 * 1024));
        assert_eq!(limits.max_image_width, Some(16384));
        assert_eq!(limits.max_image_height, Some(16384));
    }

    #[test]
    fn webp_tiff_and_ico_are_images() {
        for name in ["shore.webp", "scan.tif", "scan.tiff", "icon.ico"] {
            let path = Path::new(name);
            assert_eq!(file_kind(path), Some("image"), "{name}");
        }
        assert_eq!(file_kind(Path::new("notes.txt")), None);
    }

    #[test]
    fn library_lists_packages_images_and_scene_folders() {
        let dir = scratch("lib");
        fs::write(dir.join("shore.pkg"), b"pkg").expect("pkg");
        fs::write(dir.join("notes.txt"), b"ignore").expect("txt");
        let image = image::RgbaImage::from_pixel(1, 1, image::Rgba([9, 9, 9, 255]));
        image.save(dir.join("still.png")).expect("png");
        let scene = dir.join("Night");
        fs::create_dir(&scene).expect("scene");
        fs::write(scene.join("project.json"), r#"{"title":"Night"}"#).expect("project");
        let listing = list_path(&dir).expect("list");
        let kinds: Vec<_> = listing
            .entries
            .iter()
            .map(|entry| (entry.name.as_str(), entry.kind.as_str()))
            .collect();
        assert!(kinds.contains(&("Shore", "package")), "{kinds:?}");
        assert!(kinds.contains(&("Still", "image")), "{kinds:?}");
        assert!(kinds.contains(&("Night", "scene")), "{kinds:?}");
        assert!(!kinds.iter().any(|(name, _)| *name == "notes.txt"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn default_library_prefers_wallpaper_then_furis_then_pictures() {
        let home = scratch("lib-order");
        std::fs::create_dir_all(home.join("Pictures")).expect("pictures");
        assert_eq!(pick_library_dir(&home), home.join("Pictures"));
        std::fs::create_dir_all(home.join("Pictures").join("Furis")).expect("furis");
        assert_eq!(pick_library_dir(&home), home.join("Pictures").join("Furis"));
        std::fs::create_dir_all(home.join("Pictures").join("Lumora")).expect("lumora");
        assert_eq!(pick_library_dir(&home), home.join("Pictures").join("Furis"));
        std::fs::create_dir_all(home.join("Wallpaper")).expect("wallpaper");
        assert_eq!(pick_library_dir(&home), home.join("Wallpaper"));
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn library_listing_reports_when_the_cap_truncates() {
        let dir = scratch("library-cap");
        for index in 0..=LIBRARY_CAP {
            fs::write(dir.join(format!("w{index:04}.png")), b"x").expect("write");
        }
        let listing = list_path(&dir).expect("list");
        assert_eq!(listing.entries.len(), LIBRARY_CAP);
        assert!(listing.truncated);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn small_library_listing_is_not_truncated() {
        let dir = scratch("library-small");
        fs::write(dir.join("one.png"), b"x").expect("write");
        let listing = list_path(&dir).expect("list");
        assert_eq!(listing.entries.len(), 1);
        assert!(!listing.truncated);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn thumb_cache_names_do_not_collide_for_same_stem_and_mtime() {
        let a = thumb_cache_file(Path::new("/wallpapers/a/clip.mp4"), 1_700_000_000);
        let b = thumb_cache_file(Path::new("/wallpapers/b/clip.mp4"), 1_700_000_000);
        assert_ne!(a, b);
        assert!(a.starts_with(thumb_cache_dir()));
        assert_eq!(
            a,
            thumb_cache_file(Path::new("/wallpapers/a/clip.mp4"), 1_700_000_000)
        );
    }

    #[test]
    fn duration_cache_key_changes_with_mtime() {
        assert_ne!(
            duration_key(Path::new("/v/a.mp4"), 1),
            duration_key(Path::new("/v/a.mp4"), 2)
        );
        assert_eq!(
            duration_key(Path::new("/v/a.mp4"), 1),
            duration_key(Path::new("/v/a.mp4"), 1)
        );
    }

    #[test]
    fn missing_video_has_no_duration() {
        let missing = std::env::temp_dir().join("iris-no-such-video.mp4");
        assert_eq!(probe_duration_cached(&missing, 0, true), None);
    }

    #[test]
    fn prune_removes_old_thumbnails_only() {
        let dir = scratch("thumb-prune");
        let old = dir.join("old.png");
        let fresh = dir.join("fresh.png");
        fs::write(&old, b"old").expect("old");
        fs::write(&fresh, b"fresh").expect("fresh");
        let old_time = SystemTime::now() - std::time::Duration::from_secs(31 * 24 * 60 * 60);
        fs::OpenOptions::new()
            .write(true)
            .open(&old)
            .expect("open")
            .set_modified(old_time)
            .expect("mtime");
        prune_thumb_cache(&dir, SystemTime::now());
        assert!(!old.exists());
        assert!(fresh.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn workshop_args_require_https_and_64_hex_sha256() {
        let sha = "a".repeat(64);
        assert!(validate_workshop_args("https://example.com/a.png", &sha).is_ok());
        assert!(validate_workshop_args("http://example.com/a.png", &sha).is_err());
        assert!(validate_workshop_args("https://example.com/a.png", "abc").is_err());
        assert!(validate_workshop_args("https://example.com/a.png", &"g".repeat(64)).is_err());
    }

    #[test]
    fn workshop_catalog_signature_verifies_ed25519() {
        let key_hex = "c6ef17fd30f4dde4284ed5c943580feca64758f0cae041aa41629af293aaabae";
        let sig_hex = "c996d899a0a2e61c2a7932e6c3a31254c703575230c73835c527933dac2ba27944853bcc52b35912a63338dd78670f55ef123b888f3e0b5722be8773f986fd07";
        let bytes = br#"{"items":[{"id":"demo","title":"Demo","url":"https://example.com/demo.png","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]}"#;
        let key = parse_workshop_public_key(key_hex).expect("valid key");
        assert!(verify_workshop_signature(bytes, sig_hex, &key).is_ok());

        let mut tampered = bytes.to_vec();
        tampered.push(b' ');
        assert!(verify_workshop_signature(&tampered, sig_hex, &key).is_err());

        let mut flipped = sig_hex.to_owned();
        flipped.replace_range(0..1, "d");
        assert!(verify_workshop_signature(bytes, &flipped, &key).is_err());
        assert!(verify_workshop_signature(bytes, "not-hex", &key).is_err());

        assert!(parse_workshop_public_key("abcd").is_err());
        assert!(resolve_workshop_public_key(None, None).is_err());
        assert!(resolve_workshop_public_key(Some(key_hex.to_owned()), None).is_ok());
        assert!(resolve_workshop_public_key(None, Some(key_hex)).is_ok());
    }

    #[test]
    fn workshop_manifest_tracks_and_uninstalls_installed_files() {
        let dir = scratch("workshop");
        let imports = dir.join("Imports");
        fs::create_dir_all(&imports).expect("imports");
        let manifest = dir.join("workshop-installed.json");
        let first = imports.join("demo.png");
        let second = imports.join("demo-2.png");
        fs::write(&first, b"one").expect("first");
        fs::write(&second, b"two").expect("second");
        let entry = |path: &Path, bytes: u64| WorkshopInstalledItem {
            id: "demo".to_owned(),
            title: "Demo".to_owned(),
            path: path.display().to_string(),
            url: "https://example.com/demo.png".to_owned(),
            sha256: "a".repeat(64),
            bytes,
        };
        record_workshop_item(&manifest, &imports, entry(&first, 3)).expect("record");
        assert_eq!(list_workshop_items(&manifest).len(), 1);

        // Reinstalling the same id replaces the record and removes the old file.
        record_workshop_item(&manifest, &imports, entry(&second, 3)).expect("record again");
        assert!(!first.exists());
        assert!(second.exists());
        let listed = list_workshop_items(&manifest);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].path, second.display().to_string());

        // A hand-edited manifest pointing outside the imports folder is refused.
        let outside = dir.join("outside.png");
        fs::write(&outside, b"keep").expect("outside");
        save_workshop_items(&manifest, &[entry(&outside, 4)]).expect("manifest");
        assert!(
            uninstall_workshop_item(&manifest, &imports, &outside.display().to_string()).is_err()
        );
        assert!(outside.exists());

        // An untracked path is refused.
        assert!(
            uninstall_workshop_item(&manifest, &imports, &second.display().to_string()).is_err()
        );

        save_workshop_items(&manifest, &[]).expect("reset manifest");
        record_workshop_item(&manifest, &imports, entry(&second, 3)).expect("record second");
        uninstall_workshop_item(&manifest, &imports, &second.display().to_string())
            .expect("uninstall");
        assert!(!second.exists());
        assert!(list_workshop_items(&manifest).is_empty());

        // A missing file is pruned from the list instead of lingering.
        let third = imports.join("missing.png");
        record_workshop_item(&manifest, &imports, entry(&third, 0)).expect("record missing");
        assert!(list_workshop_items(&manifest).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_manifest_writes_do_not_drop_entries() {
        let dir = scratch("workshop-race");
        let imports = dir.join("Imports");
        fs::create_dir_all(&imports).expect("imports");
        let manifest = dir.join("workshop-installed.json");
        std::thread::scope(|scope| {
            for i in 0..8 {
                let imports = &imports;
                let manifest = &manifest;
                scope.spawn(move || {
                    let path = imports.join(format!("item-{i}.png"));
                    fs::write(&path, b"x").expect("file");
                    let entry = WorkshopInstalledItem {
                        id: format!("id-{i}"),
                        title: format!("Item {i}"),
                        path: path.display().to_string(),
                        url: "https://example.com/x.png".to_owned(),
                        sha256: "a".repeat(64),
                        bytes: 1,
                    };
                    record_workshop_item(manifest, imports, entry).expect("record");
                });
            }
        });
        // Without the manifest lock each thread loads the same list and the
        // last save wins, leaving one entry instead of eight.
        let listed = list_workshop_items(&manifest);
        assert_eq!(listed.len(), 8, "{listed:?}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_hung_child_is_killed_after_the_timeout() {
        #[cfg(windows)]
        let mut cmd = {
            let mut cmd = std::process::Command::new("cmd");
            cmd.args(["/c", "ping", "-n", "20", "127.0.0.1"]);
            cmd
        };
        #[cfg(not(windows))]
        let mut cmd = {
            let mut cmd = std::process::Command::new("sleep");
            cmd.arg("20");
            cmd
        };
        let started = std::time::Instant::now();
        assert!(!run_with_timeout(
            &mut cmd,
            std::time::Duration::from_millis(200)
        ));
        assert!(
            started.elapsed() < std::time::Duration::from_secs(10),
            "{:?}",
            started.elapsed()
        );
    }
}

/// Folder holding the daemon's daily log files.
#[tauri::command]
pub fn daemon_log_dir() -> String {
    iris_core::log_dir().display().to_string()
}

pub(crate) const RELEASES_LATEST_URL: &str =
    "https://api.github.com/repos/5456SoDa/Furis-Wallpaper/releases/latest";

/// Compare dotted numeric versions ("0.1.6" < "0.1.7"). Returns -1, 0, 1.
/// Missing parts count as 0. Non-numeric parts stop the comparison there.
pub(crate) fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let pa: Vec<&str> = a.trim_start_matches('v').split('.').collect();
    let pb: Vec<&str> = b.trim_start_matches('v').split('.').collect();
    let len = pa.len().max(pb.len());
    for i in 0..len {
        let na = pa.get(i).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let nb = pb.get(i).and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        match na.cmp(&nb) {
            Ordering::Equal => continue,
            other => return other,
        }
    }
    Ordering::Equal
}

/// Latest release tag from GitHub, or None when offline or not newer.
#[tauri::command]
pub async fn check_latest_release() -> Option<String> {
    let current = env!("CARGO_PKG_VERSION");
    let client = reqwest::Client::builder()
        .user_agent(concat!("furis/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(8))
        .https_only(true)
        .build()
        .ok()?;
    let mut resp = client.get(RELEASES_LATEST_URL).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    const MAX_RELEASE_JSON: usize = 2 * 1024 * 1024;
    let mut bytes = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if bytes.len().saturating_add(chunk.len()) > MAX_RELEASE_JSON {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    let body: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    let tag = body
        .get("tag_name")?
        .as_str()?
        .trim()
        .trim_start_matches('v');
    if compare_versions(tag, current) == std::cmp::Ordering::Greater {
        Some(tag.to_owned())
    } else {
        None
    }
}

const DROP_MEDIA_EXTENSIONS: &[&str] = &[
    "mp4", "webm", "mkv", "mov", "gif", "png", "jpg", "jpeg", "webp", "bmp",
];
const DROP_MAX_BYTES: u64 = 512 * 1024 * 1024;

/// Copy media files dropped on the window into the library folder. Files that
/// already sit in the library are returned as they are.
#[tauri::command]
pub async fn import_media_files(
    paths: Vec<String>,
    library_path: String,
) -> Result<Vec<String>, String> {
    let trimmed = library_path.trim();
    if trimmed.is_empty() {
        return Err("library folder is empty".to_owned());
    }
    let library = PathBuf::from(trimmed);
    tauri::async_runtime::spawn_blocking(move || import_media_blocking(paths, library))
        .await
        .map_err(|err| format!("import: {err}"))?
}

fn import_media_blocking(paths: Vec<String>, library: PathBuf) -> Result<Vec<String>, String> {
    fs::create_dir_all(&library).map_err(|err| format!("{}: {err}", library.display()))?;
    let library = library.canonicalize().unwrap_or(library);
    let mut added = Vec::new();
    for raw in paths {
        let source = PathBuf::from(raw.trim());
        let extension = source
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if !DROP_MEDIA_EXTENSIONS.contains(&extension.as_str()) {
            continue;
        }
        let meta = match fs::metadata(&source) {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        if !meta.is_file() {
            continue;
        }
        let name = source
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| source.display().to_string());
        if meta.len() > DROP_MAX_BYTES {
            return Err(format!("{name}: file is larger than 512 MiB"));
        }
        let canonical = source.canonicalize().unwrap_or_else(|_| source.clone());
        if canonical.parent() == Some(library.as_path()) {
            added.push(source.display().to_string());
            continue;
        }
        let stem = source
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("wallpaper");
        let mut source_file =
            fs::File::open(&source).map_err(|err| format!("open {name}: {err}"))?;
        let (destination, mut file) =
            crate::import_url::create_unique(&library, &stem, &extension)?;
        if let Err(err) = std::io::copy(&mut source_file, &mut file) {
            drop(file);
            let _ = fs::remove_file(&destination);
            return Err(format!("copy {name}: {err}"));
        }
        added.push(destination.display().to_string());
    }
    Ok(added)
}

const WORKSHOP_MAX_BYTES: usize = 2 * 1024 * 1024;
const WORKSHOP_SIG_MAX_BYTES: usize = 4096;
const WORKSHOP_MANIFEST: &str = "workshop-installed.json";

/// One Workshop item installed into `Pictures/Furis/Imports`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkshopInstalledItem {
    pub id: String,
    pub title: String,
    pub path: String,
    pub url: String,
    pub sha256: String,
    pub bytes: u64,
}

pub(crate) fn resolve_workshop_public_key(
    runtime: Option<String>,
    compiled: Option<&str>,
) -> Result<[u8; 32], String> {
    let raw = runtime
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            compiled
                .map(str::to_owned)
                .filter(|value| !value.trim().is_empty())
        })
        .ok_or_else(|| {
            "catalog: signing key is not configured (set FURIS_WORKSHOP_PUBLIC_KEY)".to_owned()
        })?;
    parse_workshop_public_key(&raw)
}

fn parse_workshop_public_key(raw: &str) -> Result<[u8; 32], String> {
    let bytes = hex::decode(raw.trim())
        .map_err(|_| "catalog: public key must be 64 hex characters".to_owned())?;
    let key: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "catalog: public key must be 64 hex characters".to_owned())?;
    ed25519_dalek::VerifyingKey::from_bytes(&key)
        .map_err(|_| "catalog: public key is not a valid Ed25519 key".to_owned())?;
    Ok(key)
}

fn workshop_public_key() -> Result<[u8; 32], String> {
    resolve_workshop_public_key(
        std::env::var("FURIS_WORKSHOP_PUBLIC_KEY").ok(),
        option_env!("FURIS_WORKSHOP_PUBLIC_KEY"),
    )
}

fn verify_workshop_signature(
    bytes: &[u8],
    signature_hex: &str,
    key: &[u8; 32],
) -> Result<(), String> {
    let raw = hex::decode(signature_hex.trim())
        .map_err(|_| "catalog: signature must be 128 hex characters".to_owned())?;
    let signature_bytes: [u8; 64] = raw
        .try_into()
        .map_err(|_| "catalog: signature must be 128 hex characters".to_owned())?;
    let verifying = ed25519_dalek::VerifyingKey::from_bytes(key)
        .map_err(|_| "catalog: public key is not a valid Ed25519 key".to_owned())?;
    let signature = ed25519_dalek::Signature::from_bytes(&signature_bytes);
    verifying
        .verify_strict(bytes, &signature)
        .map_err(|_| "catalog: signature does not match the catalog".to_owned())
}

async fn fetch_workshop_bytes(
    client: &reqwest::Client,
    url: reqwest::Url,
    max: usize,
    label: &str,
) -> Result<Vec<u8>, String> {
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|err| format!("{label}: {err}"))?;
    if !response.status().is_success() {
        return Err(format!("{label}: HTTP {}", response.status()));
    }
    if let Some(length) = response.content_length() {
        if length > max as u64 {
            return Err(format!("{label}: file is too large"));
        }
    }
    // Stream in chunks and stop at the cap: a server without a
    // Content-Length must not be able to buffer an unbounded body.
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| format!("{label}: {err}"))?
    {
        if bytes.len().saturating_add(chunk.len()) > max {
            return Err(format!("{label}: file is too large"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// Fetch the static Workshop catalog over HTTPS, verify its Ed25519
/// signature against `FURIS_WORKSHOP_PUBLIC_KEY`, and check its schema.
/// The detached signature lives at `<catalog-url>.sig` as 128 hex characters
/// (or 64 raw bytes) over the exact catalog file bytes.
#[tauri::command]
pub async fn workshop_catalog(url: String) -> Result<serde_json::Value, String> {
    let parsed = reqwest::Url::parse(url.trim()).map_err(|err| format!("catalog url: {err}"))?;
    if parsed.scheme() != "https" {
        return Err("catalog url must use https".to_owned());
    }
    let mut signature_url = parsed.clone();
    signature_url.set_path(&format!("{}.sig", parsed.path()));
    signature_url.set_fragment(None);
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|err| format!("catalog: {err}"))?;
    let bytes = fetch_workshop_bytes(&client, parsed, WORKSHOP_MAX_BYTES, "catalog").await?;
    let key = workshop_public_key()?;
    let signature_bytes = fetch_workshop_bytes(
        &client,
        signature_url,
        WORKSHOP_SIG_MAX_BYTES,
        "catalog signature",
    )
    .await?;
    let signature_hex = match std::str::from_utf8(&signature_bytes) {
        Ok(text) if text.trim().len() == 128 => text.trim().to_owned(),
        _ if signature_bytes.len() == 64 => hex::encode(&signature_bytes),
        _ => return Err("catalog signature: expected 128 hex characters".to_owned()),
    };
    verify_workshop_signature(&bytes, &signature_hex, &key)?;
    let value: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|err| format!("catalog: invalid JSON ({err})"))?;
    validate_workshop_catalog(&value)?;
    Ok(value)
}

fn validate_workshop_catalog(value: &serde_json::Value) -> Result<(), String> {
    let items = value
        .get("items")
        .and_then(|items| items.as_array())
        .ok_or_else(|| "catalog: missing items list".to_owned())?;
    for item in items {
        let url = item
            .get("url")
            .and_then(|url| url.as_str())
            .ok_or_else(|| "catalog: item has no url".to_owned())?;
        if !url.starts_with("https://") {
            return Err("catalog: item url must use https".to_owned());
        }
        let sha = item
            .get("sha256")
            .and_then(|sha| sha.as_str())
            .ok_or_else(|| "catalog: item has no sha256".to_owned())?;
        if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("catalog: item sha256 is not a 64 digit hex string".to_owned());
        }
    }
    Ok(())
}

fn validate_workshop_args(url: &str, sha256: &str) -> Result<(), String> {
    if !url.trim().starts_with("https://") {
        return Err("workshop: only https links can be installed".to_owned());
    }
    if sha256.len() != 64 || !sha256.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("workshop: sha256 must be 64 hex characters".to_owned());
    }
    Ok(())
}

fn workshop_manifest_path() -> PathBuf {
    crate::store::data_dir().join(WORKSHOP_MANIFEST)
}

/// Serializes every read-modify-write of the Workshop manifest. Install,
/// uninstall, and listing run on different blocking threads; without this
/// lock two of them can load the same list and the last save wins, dropping
/// an entry (and leaking its file).
static WORKSHOP_MANIFEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn lock_workshop_manifest() -> std::sync::MutexGuard<'static, ()> {
    WORKSHOP_MANIFEST_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn load_workshop_items(manifest: &Path) -> Vec<WorkshopInstalledItem> {
    const MAX_MANIFEST_BYTES: u64 = 2 * 1024 * 1024;
    let Ok(meta) = fs::symlink_metadata(manifest) else {
        return Vec::new();
    };
    if !meta.file_type().is_file() || meta.len() > MAX_MANIFEST_BYTES {
        return Vec::new();
    }
    fs::read(manifest)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_workshop_items(manifest: &Path, items: &[WorkshopInstalledItem]) -> Result<(), String> {
    if let Some(parent) = manifest.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("workshop: {}: {err}", parent.display()))?;
    }
    let data = serde_json::to_vec_pretty(items).map_err(|err| format!("workshop: {err}"))?;
    // Write a sibling temp file and rename it over the manifest so a crash
    // mid-write cannot truncate the list and leak installed files.
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let seq = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = manifest.with_extension(format!("json.{}-{seq}.tmp", std::process::id()));
    fs::write(&tmp, data).map_err(|err| format!("workshop: {}: {err}", tmp.display()))?;
    if let Err(err) = fs::rename(&tmp, manifest) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("workshop: {}: {err}", manifest.display()));
    }
    Ok(())
}

fn remove_workshop_file(path: &Path, imports: &Path) -> Result<(), String> {
    let Some(parent) = path.parent() else {
        return Err("workshop: refusing to remove a file outside the imports folder".to_owned());
    };
    let imports_canon = imports
        .canonicalize()
        .map_err(|err| format!("workshop: {}: {err}", imports.display()))?;
    let parent_canon = parent
        .canonicalize()
        .map_err(|err| format!("workshop: {}: {err}", parent.display()))?;
    if parent_canon != imports_canon {
        return Err("workshop: refusing to remove a file outside the imports folder".to_owned());
    }
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("workshop: remove {}: {err}", path.display())),
    }
}

fn record_workshop_item(
    manifest: &Path,
    imports: &Path,
    entry: WorkshopInstalledItem,
) -> Result<(), String> {
    let old_path = {
        let _guard = lock_workshop_manifest();
        let mut items = load_workshop_items(manifest);
        let old_path = items
            .iter()
            .find(|item| item.id == entry.id && item.path != entry.path)
            .map(|item| item.path.clone());
        items.retain(|item| item.id != entry.id && item.path != entry.path);
        items.push(entry);
        save_workshop_items(manifest, &items)?;
        old_path
    };
    if let Some(old_path) = old_path {
        if let Err(err) = remove_workshop_file(Path::new(&old_path), imports) {
            tracing::warn!("workshop: old install cleanup: {err}");
        }
    }
    Ok(())
}

fn list_workshop_items(manifest: &Path) -> Vec<WorkshopInstalledItem> {
    let _guard = lock_workshop_manifest();
    let items = load_workshop_items(manifest);
    let existing: Vec<_> = items
        .iter()
        .filter(|item| fs::metadata(&item.path).is_ok_and(|meta| meta.is_file()))
        .cloned()
        .collect();
    if existing.len() != items.len() {
        let _ = save_workshop_items(manifest, &existing);
    }
    existing
}

fn uninstall_workshop_item(manifest: &Path, imports: &Path, path: &str) -> Result<(), String> {
    let _guard = lock_workshop_manifest();
    let mut items = load_workshop_items(manifest);
    let Some(index) = items.iter().position(|item| item.path == path) else {
        return Err("workshop: item is not installed through Workshop".to_owned());
    };
    let file_path = PathBuf::from(&items[index].path);
    remove_workshop_file(&file_path, imports)?;
    items.remove(index);
    save_workshop_items(manifest, &items)
}

/// Download one Workshop item through the guarded URL importer, check its
/// SHA-256 against the catalog, and record it for the uninstall flow. A
/// mismatch deletes the file.
#[tauri::command]
pub async fn workshop_install(
    url: String,
    sha256: String,
    id: Option<String>,
    title: Option<String>,
) -> Result<crate::import_url::ImportedMedia, String> {
    validate_workshop_args(&url, &sha256)?;
    let source_url = url.clone();
    let imported = crate::import_url::import_media_url(url).await?;
    let digest = {
        let path = imported.path.clone();
        tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
            let mut file = fs::File::open(&path).map_err(|err| format!("verify: {err}"))?;
            let mut hasher = sha2::Sha256::new();
            std::io::copy(&mut file, &mut hasher).map_err(|err| format!("verify: {err}"))?;
            Ok(hex::encode(hasher.finalize()))
        })
        .await
        .map_err(|err| format!("verify: {err}"))??
    };
    if !digest.eq_ignore_ascii_case(sha256.trim()) {
        let _ = fs::remove_file(&imported.path);
        return Err("verify: SHA-256 does not match the catalog".to_owned());
    }
    let imports = crate::import_url::import_dir()?;
    let manifest = workshop_manifest_path();
    let id = id
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| source_url.clone());
    let title = title
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| {
            Path::new(&imported.path)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| source_url.clone())
        });
    let entry = WorkshopInstalledItem {
        id,
        title,
        path: imported.path.clone(),
        url: source_url,
        sha256: sha256.trim().to_ascii_lowercase(),
        bytes: imported.bytes,
    };
    if let Err(err) = record_workshop_item(&manifest, &imports, entry) {
        let _ = fs::remove_file(&imported.path);
        return Err(err);
    }
    Ok(imported)
}

/// Installed Workshop items whose files still exist.
#[tauri::command]
pub async fn workshop_installed() -> Result<Vec<WorkshopInstalledItem>, String> {
    let manifest = workshop_manifest_path();
    tauri::async_runtime::spawn_blocking(move || list_workshop_items(&manifest))
        .await
        .map_err(|err| format!("workshop: {err}"))
}

/// Remove one Workshop-installed file and its manifest entry.
#[tauri::command]
pub async fn workshop_uninstall(path: String) -> Result<(), String> {
    let imports = crate::import_url::import_dir()?;
    let manifest = workshop_manifest_path();
    tauri::async_runtime::spawn_blocking(move || {
        uninstall_workshop_item(&manifest, &imports, path.trim())
    })
    .await
    .map_err(|err| format!("workshop: {err}"))?
}

#[cfg(test)]
mod version_tests {
    use super::compare_versions;
    use std::cmp::Ordering;

    #[test]
    fn version_order() {
        assert_eq!(compare_versions("0.1.6", "0.1.7"), Ordering::Less);
        assert_eq!(compare_versions("0.1.7", "0.1.6"), Ordering::Greater);
        assert_eq!(compare_versions("0.1.6", "0.1.6"), Ordering::Equal);
        assert_eq!(compare_versions("v0.1.6", "0.1.6"), Ordering::Equal);
        assert_eq!(compare_versions("0.2", "0.1.9"), Ordering::Greater);
        assert_eq!(compare_versions("1.0.0", "0.9.9"), Ordering::Greater);
    }
}
