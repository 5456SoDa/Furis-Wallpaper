//! SQLite store for the Slint manager.
//!
//! One file lives at `%LOCALAPPDATA%\iris\furis.db`. The old manager kept
//! settings in WebView `localStorage`, which a native build cannot read, so
//! the first launch migrates two plain files when they exist:
//! `library-folder.txt` (written by the old asset scope) and an optional
//! `settings.json` beside the database. Nothing outside the chosen library
//! folder is trusted as a wallpaper path.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

/// One saved wallpaper (favourite, recent, or playlist row).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWallpaper {
    pub path: String,
    pub kind: String,
    pub title: String,
}

/// Manager settings persisted in SQLite.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub language: String,
    pub theme: String,
    pub accent_color: String,
    pub library_path: String,
    pub scale: String,
    pub volume: f64,
    pub muted: bool,
    pub looping: bool,
    pub rate: f64,
    pub fps_cap: String,
    pub battery_fps: String,
    pub render_scale: f64,
    pub battery_static: bool,
    pub gpu_preference: String,
    pub pause_on_fullscreen: bool,
    pub pause_on_game: bool,
    pub audio_reactive: bool,
    pub react_to_mouse: bool,
    pub tint_with_wallpaper: bool,
    pub check_for_updates: bool,
    pub onboarding_seen: bool,
    pub reduced_motion: bool,
    pub acrylic: bool,
    pub sidebar_collapsed: bool,
    pub library_view_mode: String,
    pub glass_preset: i64,
    pub glass_opacity: f64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "en".to_owned(),
            theme: "dark".to_owned(),
            accent_color: String::new(),
            library_path: String::new(),
            scale: "fill".to_owned(),
            volume: 1.0,
            muted: false,
            looping: true,
            rate: 1.0,
            fps_cap: "60".to_owned(),
            battery_fps: "15".to_owned(),
            render_scale: 1.0,
            battery_static: false,
            gpu_preference: "auto".to_owned(),
            pause_on_fullscreen: true,
            pause_on_game: true,
            audio_reactive: false,
            react_to_mouse: true,
            tint_with_wallpaper: false,
            check_for_updates: true,
            onboarding_seen: false,
            reduced_motion: false,
            acrylic: true,
            sidebar_collapsed: false,
            library_view_mode: "grid".to_owned(),
            glass_preset: 0,
            glass_opacity: 0.74,
        }
    }
}

/// `%LOCALAPPDATA%\iris` (falls back to home, then `.`).
pub fn data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .or_else(|| std::env::var_os("HOME"))
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("iris")
}

/// Database path: `%LOCALAPPDATA%\iris\furis.db`.
pub fn db_path() -> PathBuf {
    data_dir().join("furis.db")
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    language TEXT NOT NULL,
    theme TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    library_path TEXT NOT NULL,
    scale TEXT NOT NULL,
    volume REAL NOT NULL,
    muted INTEGER NOT NULL,
    looping INTEGER NOT NULL,
    rate REAL NOT NULL,
    fps_cap TEXT NOT NULL,
    battery_fps TEXT NOT NULL,
    render_scale REAL NOT NULL,
    battery_static INTEGER NOT NULL,
    gpu_preference TEXT NOT NULL,
    pause_on_fullscreen INTEGER NOT NULL,
    pause_on_game INTEGER NOT NULL,
    audio_reactive INTEGER NOT NULL,
    react_to_mouse INTEGER NOT NULL,
    tint_with_wallpaper INTEGER NOT NULL,
    check_for_updates INTEGER NOT NULL,
    onboarding_seen INTEGER NOT NULL,
    reduced_motion INTEGER NOT NULL,
    acrylic INTEGER NOT NULL,
    sidebar_collapsed INTEGER NOT NULL,
    library_view_mode TEXT NOT NULL,
    glass_preset INTEGER NOT NULL DEFAULT 0,
    glass_opacity REAL NOT NULL DEFAULT 0.74
);
CREATE TABLE IF NOT EXISTS wallpapers (
    bucket TEXT NOT NULL,
    pos INTEGER NOT NULL,
    path TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    PRIMARY KEY (bucket, pos)
);
CREATE TABLE IF NOT EXISTS playlist_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL,
    minutes INTEGER NOT NULL,
    seconds INTEGER NOT NULL,
    shuffle INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS volume_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    volume REAL NOT NULL,
    muted INTEGER NOT NULL
);
";

/// Open (creating when needed) the store at `path`, run migrations, and
/// import legacy hints. Safe to call on every launch.
pub fn open_store(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| format!("create data folder: {err}"))?;
    }
    let conn = Connection::open(path).map_err(|err| format!("open database: {err}"))?;
    conn.execute_batch(SCHEMA)
        .map_err(|err| format!("database schema: {err}"))?;
    // Older databases lack the glass columns; add them in place.
    let _ = conn.execute(
        "ALTER TABLE settings ADD COLUMN glass_preset INTEGER NOT NULL DEFAULT 0",
        [],
    );
    let _ = conn.execute(
        "ALTER TABLE settings ADD COLUMN glass_opacity REAL NOT NULL DEFAULT 0.74",
        [],
    );
    migrate_legacy(&conn, path);
    migrate_scale_default(&conn);
    Ok(conn)
}

/// One-time step for databases written by builds that shipped `stretch` as
/// the first-run scale. A manual choice made after this step is kept.
fn migrate_scale_default(conn: &Connection) {
    let done: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM app_meta WHERE key = 'scale_default_v2'",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);
    if done > 0 {
        return;
    }
    let _ = conn.execute(
        "UPDATE settings SET scale = 'fill' WHERE scale = 'stretch'",
        [],
    );
    let _ = conn.execute(
        "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('scale_default_v2', '1')",
        [],
    );
}

/// Saved mute flag and volume for the tray Mute item.
pub fn load_volume_state(conn: &Connection) -> Option<(f64, bool)> {
    conn.query_row(
        "SELECT volume, muted FROM volume_state WHERE id = 1",
        [],
        |row| Ok((row.get::<_, f64>(0)?, row.get::<_, i64>(1)? != 0)),
    )
    .ok()
}

pub fn save_volume_state(conn: &Connection, volume: f64, muted: bool) -> Result<(), String> {
    conn.execute(
        "INSERT INTO volume_state (id, volume, muted) VALUES (1, ?1, ?2)
         ON CONFLICT(id) DO UPDATE SET volume = excluded.volume, muted = excluded.muted",
        params![volume, i64::from(muted)],
    )
    .map(|_| ())
    .map_err(|err| format!("save volume: {err}"))
}

fn migrate_legacy(conn: &Connection, db: &Path) {
    let dir = db.parent().unwrap_or(Path::new("."));
    let mut settings = load_settings_blocking(conn).unwrap_or_default();

    // library-folder.txt: the only trustworthy hint the Tauri build wrote.
    if settings.library_path.is_empty() {
        if let Ok(raw) = std::fs::read_to_string(dir.join("library-folder.txt")) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
                settings.library_path = trimmed.to_owned();
                let _ = save_settings_blocking(conn, &settings);
            }
        }
    }
    // Optional settings.json export (manual migration path). Parse leniently:
    // unknown or wrong-typed fields keep defaults, same rule as the old UI.
    // Apply only once so later in-app changes are not overwritten on relaunch.
    if !legacy_settings_migrated(conn) {
        let legacy = dir.join("settings.json");
        if legacy.is_file() {
            if let Ok(text) = std::fs::read_to_string(&legacy) {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                    if let Some(obj) = value.as_object() {
                        let mut next = settings.clone();
                        apply_legacy(obj, &mut next);
                        let _ = save_settings_blocking(conn, &next);
                        // Keep the file as a backup; do not delete user data.
                    }
                }
            }
        }
        // Mark even when the file is absent so the check is not repeated.
        mark_legacy_settings_migrated(conn);
    }
}

fn legacy_settings_migrated(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM app_meta WHERE key = 'legacy_settings_v1'",
        [],
        |row| row.get::<_, i64>(0),
    )
    .unwrap_or(0)
        > 0
}

fn mark_legacy_settings_migrated(conn: &Connection) {
    let _ = conn.execute(
        "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('legacy_settings_v1', '1')",
        [],
    );
}

fn apply_legacy(obj: &serde_json::Map<String, serde_json::Value>, s: &mut Settings) {
    let text = |key: &str| obj.get(key).and_then(|v| v.as_str()).map(str::to_owned);
    let flag = |key: &str| obj.get(key).and_then(|v| v.as_bool());
    let num = |key: &str| obj.get(key).and_then(|v| v.as_f64());
    if let Some(v) = text("language").filter(|v| v == "en" || v == "th") {
        s.language = v;
    }
    if let Some(v) = text("theme").filter(|v| ["light", "dark", "system"].contains(&v.as_str())) {
        s.theme = v;
    }
    if let Some(v) = text("accentColor") {
        s.accent_color = if v.is_empty() || is_hex(&v) {
            v
        } else {
            String::new()
        };
    }
    if let Some(v) = text("libraryPath").filter(|v| Path::new(v).is_dir()) {
        s.library_path = v;
    }
    if let Some(v) =
        text("scale").filter(|v| ["fill", "fit", "stretch", "center"].contains(&v.as_str()))
    {
        s.scale = v;
    }
    if let Some(v) = num("volume").filter(|v| (0.0..=1.0).contains(v)) {
        s.volume = v;
    }
    if let Some(v) = flag("muted") {
        s.muted = v;
    }
    if let Some(v) = flag("looping") {
        s.looping = v;
    }
    if let Some(v) = num("rate").filter(|v| *v > 0.0 && *v <= 8.0) {
        s.rate = v;
    }
    if let Some(v) =
        text("fpsCap").filter(|v| v.is_empty() || v.chars().all(|c| c.is_ascii_digit()))
    {
        s.fps_cap = v;
    }
    if let Some(v) =
        text("batteryFps").filter(|v| v.is_empty() || v.chars().all(|c| c.is_ascii_digit()))
    {
        s.battery_fps = v;
    }
    if let Some(v) = num("renderScale").filter(|v| (0.5..=1.0).contains(v)) {
        s.render_scale = v;
    }
    if let Some(v) = flag("batteryStatic") {
        s.battery_static = v;
    }
    if let Some(v) =
        text("gpuPreference").filter(|v| ["auto", "discrete", "integrated"].contains(&v.as_str()))
    {
        s.gpu_preference = v;
    }
    if let Some(v) = flag("pauseOnFullscreen") {
        s.pause_on_fullscreen = v;
    }
    if let Some(v) = flag("pauseOnGame") {
        s.pause_on_game = v;
    }
    if let Some(v) = flag("audioReactive") {
        s.audio_reactive = v;
    }
    if let Some(v) = flag("reactToMouse") {
        s.react_to_mouse = v;
    }
    if let Some(v) = flag("tintWithWallpaper") {
        s.tint_with_wallpaper = v;
    }
    if let Some(v) = flag("checkForUpdates") {
        s.check_for_updates = v;
    }
    // Existing users already handled the tour in the old build.
    s.onboarding_seen = flag("onboardingSeen").unwrap_or(true);
}

fn is_hex(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

fn b(value: bool) -> i64 {
    if value { 1 } else { 0 }
}

/// Load settings, or defaults when the row is missing.
pub fn load_settings_blocking(conn: &Connection) -> Result<Settings, String> {
    let mut stmt = conn
        .prepare(
            "SELECT language, theme, accent_color, library_path, scale, volume, muted, looping, \
             rate, fps_cap, battery_fps, render_scale, battery_static, gpu_preference, \
             pause_on_fullscreen, pause_on_game, audio_reactive, react_to_mouse, \
             tint_with_wallpaper, check_for_updates, onboarding_seen, reduced_motion, acrylic, \
             sidebar_collapsed, library_view_mode, glass_preset, glass_opacity FROM settings WHERE id = 1",
        )
        .map_err(|err| err.to_string())?;
    let row = stmt.query_row([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, f64>(5)?,
            r.get::<_, i64>(6)?,
            r.get::<_, i64>(7)?,
            r.get::<_, f64>(8)?,
            r.get::<_, String>(9)?,
            r.get::<_, String>(10)?,
            r.get::<_, f64>(11)?,
            r.get::<_, i64>(12)?,
            r.get::<_, String>(13)?,
            r.get::<_, i64>(14)?,
            r.get::<_, i64>(15)?,
            r.get::<_, i64>(16)?,
            r.get::<_, i64>(17)?,
            r.get::<_, i64>(18)?,
            r.get::<_, i64>(19)?,
            r.get::<_, i64>(20)?,
            r.get::<_, i64>(21)?,
            r.get::<_, i64>(22)?,
            r.get::<_, i64>(23)?,
            r.get::<_, String>(24)?,
            r.get::<_, i64>(25)?,
            r.get::<_, f64>(26)?,
        ))
    });
    match row {
        Ok(v) => Ok(Settings {
            language: v.0,
            theme: v.1,
            accent_color: v.2,
            library_path: v.3,
            scale: v.4,
            volume: v.5,
            muted: v.6 != 0,
            looping: v.7 != 0,
            rate: v.8,
            fps_cap: v.9,
            battery_fps: v.10,
            render_scale: v.11,
            battery_static: v.12 != 0,
            gpu_preference: v.13,
            pause_on_fullscreen: v.14 != 0,
            pause_on_game: v.15 != 0,
            audio_reactive: v.16 != 0,
            react_to_mouse: v.17 != 0,
            tint_with_wallpaper: v.18 != 0,
            check_for_updates: v.19 != 0,
            onboarding_seen: v.20 != 0,
            reduced_motion: v.21 != 0,
            acrylic: v.22 != 0,
            sidebar_collapsed: v.23 != 0,
            library_view_mode: v.24,
            glass_preset: v.25,
            glass_opacity: v.26,
        }),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Settings::default()),
        Err(err) => Err(err.to_string()),
    }
}

/// Persist the whole settings row.
pub fn save_settings_blocking(conn: &Connection, s: &Settings) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings (id, language, theme, accent_color, library_path, scale, volume, \
         muted, looping, rate, fps_cap, battery_fps, render_scale, battery_static, \
         gpu_preference, pause_on_fullscreen, pause_on_game, audio_reactive, react_to_mouse, \
         tint_with_wallpaper, check_for_updates, onboarding_seen, reduced_motion, acrylic, \
         sidebar_collapsed, library_view_mode, glass_preset, glass_opacity) \
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, \
         ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27) \
         ON CONFLICT(id) DO UPDATE SET language=excluded.language, theme=excluded.theme, \
         accent_color=excluded.accent_color, library_path=excluded.library_path, \
         scale=excluded.scale, volume=excluded.volume, muted=excluded.muted, \
         looping=excluded.looping, rate=excluded.rate, fps_cap=excluded.fps_cap, \
         battery_fps=excluded.battery_fps, render_scale=excluded.render_scale, \
         battery_static=excluded.battery_static, gpu_preference=excluded.gpu_preference, \
         pause_on_fullscreen=excluded.pause_on_fullscreen, pause_on_game=excluded.pause_on_game, \
         audio_reactive=excluded.audio_reactive, react_to_mouse=excluded.react_to_mouse, \
         tint_with_wallpaper=excluded.tint_with_wallpaper, \
         check_for_updates=excluded.check_for_updates, onboarding_seen=excluded.onboarding_seen, \
         reduced_motion=excluded.reduced_motion, acrylic=excluded.acrylic, \
         sidebar_collapsed=excluded.sidebar_collapsed, \
         library_view_mode=excluded.library_view_mode, \
         glass_preset=excluded.glass_preset, glass_opacity=excluded.glass_opacity",
        params![
            s.language,
            s.theme,
            s.accent_color,
            s.library_path,
            s.scale,
            s.volume,
            b(s.muted),
            b(s.looping),
            s.rate,
            s.fps_cap,
            s.battery_fps,
            s.render_scale,
            b(s.battery_static),
            s.gpu_preference,
            b(s.pause_on_fullscreen),
            b(s.pause_on_game),
            b(s.audio_reactive),
            b(s.react_to_mouse),
            b(s.tint_with_wallpaper),
            b(s.check_for_updates),
            b(s.onboarding_seen),
            b(s.reduced_motion),
            b(s.acrylic),
            b(s.sidebar_collapsed),
            s.library_view_mode,
            s.glass_preset,
            s.glass_opacity
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

/// Replace one bucket (`favorites`, `recent`, `playlist`) preserving order.
pub fn save_bucket_blocking(
    conn: &Connection,
    bucket: &str,
    items: &[SavedWallpaper],
) -> Result<(), String> {
    let tx = conn
        .unchecked_transaction()
        .map_err(|err| err.to_string())?;
    tx.execute("DELETE FROM wallpapers WHERE bucket = ?1", params![bucket])
        .map_err(|err| err.to_string())?;
    for (pos, item) in items.iter().enumerate() {
        tx.execute(
            "INSERT INTO wallpapers (bucket, pos, path, kind, title) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![bucket, pos as i64, item.path, item.kind, item.title],
        )
        .map_err(|err| err.to_string())?;
    }
    tx.commit().map_err(|err| err.to_string())
}

/// Read one bucket in saved order.
pub fn load_bucket_blocking(
    conn: &Connection,
    bucket: &str,
) -> Result<Vec<SavedWallpaper>, String> {
    let mut stmt = conn
        .prepare("SELECT path, kind, title FROM wallpapers WHERE bucket = ?1 ORDER BY pos")
        .map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map(params![bucket], |r| {
            Ok(SavedWallpaper {
                path: r.get(0)?,
                kind: r.get(1)?,
                title: r.get(2)?,
            })
        })
        .map_err(|err| err.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|err| err.to_string())?);
    }
    Ok(out)
}

/// Playlist timer metadata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlaylistMeta {
    pub enabled: bool,
    pub minutes: i64,
    pub seconds: i64,
    pub shuffle: bool,
}

impl Default for PlaylistMeta {
    fn default() -> Self {
        Self {
            enabled: false,
            minutes: 30,
            seconds: 1800,
            shuffle: false,
        }
    }
}

/// Load playlist metadata (defaults when unset).
pub fn load_playlist_meta(conn: &Connection) -> Result<PlaylistMeta, String> {
    let row = conn.query_row(
        "SELECT enabled, minutes, seconds, shuffle FROM playlist_meta WHERE id = 1",
        [],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
            ))
        },
    );
    match row {
        Ok((e, m, s, sh)) => Ok(PlaylistMeta {
            enabled: e != 0,
            minutes: m.max(1),
            seconds: s.max(5),
            shuffle: sh != 0,
        }),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(PlaylistMeta::default()),
        Err(err) => Err(err.to_string()),
    }
}

/// Save playlist metadata.
pub fn save_playlist_meta(conn: &Connection, meta: &PlaylistMeta) -> Result<(), String> {
    conn.execute(
        "INSERT INTO playlist_meta (id, enabled, minutes, seconds, shuffle) VALUES (1, ?1, ?2, ?3, ?4) \
         ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled, minutes=excluded.minutes, \
         seconds=excluded.seconds, shuffle=excluded.shuffle",
        params![b(meta.enabled), meta.minutes, meta.seconds, b(meta.shuffle)],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "furis-store-{label}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).expect("scratch");
        dir.join("furis.db")
    }

    #[test]
    fn settings_roundtrip_and_buckets_keep_order() {
        let path = scratch("roundtrip");
        let conn = open_store(&path).expect("open");
        let mut s = Settings::default();
        s.library_path = "C:/wallpapers".to_owned();
        s.accent_color = "#2563eb".to_owned();
        s.volume = 0.5;
        save_settings_blocking(&conn, &s).expect("save");
        let loaded = load_settings_blocking(&conn).expect("load");
        assert_eq!(loaded.library_path, "C:/wallpapers");
        assert_eq!(loaded.accent_color, "#2563eb");
        assert_eq!(loaded.volume, 0.5);

        let items = vec![
            SavedWallpaper {
                path: "a.mp4".into(),
                kind: "video".into(),
                title: "A".into(),
            },
            SavedWallpaper {
                path: "b.png".into(),
                kind: "image".into(),
                title: "B".into(),
            },
        ];
        save_bucket_blocking(&conn, "favorites", &items).expect("bucket");
        let back = load_bucket_blocking(&conn, "favorites").expect("read bucket");
        assert_eq!(back, items);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn legacy_library_hint_is_imported() {
        let path = scratch("legacy");
        let dir = path.parent().expect("dir");
        let lib = dir.join("wallpapers");
        std::fs::create_dir_all(&lib).expect("lib");
        std::fs::write(dir.join("library-folder.txt"), lib.display().to_string()).expect("hint");
        let conn = open_store(&path).expect("open");
        let loaded = load_settings_blocking(&conn).expect("load");
        assert_eq!(loaded.library_path, lib.display().to_string());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn legacy_settings_json_is_applied_once() {
        let path = scratch("legacy-json");
        let dir = path.parent().expect("dir");
        std::fs::write(
            dir.join("settings.json"),
            r#"{"language":"th","volume":0.25}"#,
        )
        .expect("legacy");
        let conn = open_store(&path).expect("open");
        let first = load_settings_blocking(&conn).expect("load");
        assert_eq!(first.language, "th");
        assert_eq!(first.volume, 0.25);

        let mut changed = first.clone();
        changed.language = "en".to_owned();
        changed.volume = 0.9;
        save_settings_blocking(&conn, &changed).expect("save");
        drop(conn);

        let conn = open_store(&path).expect("reopen");
        let second = load_settings_blocking(&conn).expect("load again");
        assert_eq!(second.language, "en");
        assert_eq!(second.volume, 0.9);
        let _ = std::fs::remove_dir_all(dir);
    }
}
