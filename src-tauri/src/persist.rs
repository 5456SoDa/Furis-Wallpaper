//! SQLite-backed settings/buckets commands for the React UI.
//! First launch: if the DB has no settings row yet, the UI sends the old
//! localStorage value once (`importLegacySettings`) and this module writes
//! it. After that SQLite is the only store.

use std::sync::Mutex;

use tauri::State;

use crate::store::{self, PlaylistMeta, SavedWallpaper, Settings};

pub struct StoreState(pub Mutex<rusqlite::Connection>);

fn with_conn<T>(
    state: &State<'_, StoreState>,
    f: impl FnOnce(&rusqlite::Connection) -> Result<T, String>,
) -> Result<T, String> {
    let conn = state.0.lock().map_err(|e| format!("store lock: {e}"))?;
    f(&conn)
}

/// Full settings + buckets in one payload (camelCase to match TS).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerPersisted {
    pub settings: Settings,
    pub favorites: Vec<SavedWallpaper>,
    pub recent: Vec<SavedWallpaper>,
    pub playlist: Vec<SavedWallpaper>,
    pub playlist_meta: PlaylistMeta,
}

#[tauri::command]
pub fn load_manager_state(state: State<'_, StoreState>) -> Result<ManagerPersisted, String> {
    with_conn(&state, |conn| {
        Ok(ManagerPersisted {
            settings: store::load_settings_blocking(conn)?,
            favorites: store::load_bucket_blocking(conn, "favorites")?,
            recent: store::load_bucket_blocking(conn, "recent")?,
            playlist: store::load_bucket_blocking(conn, "playlist")?,
            playlist_meta: store::load_playlist_meta(conn)?,
        })
    })
}

#[tauri::command]
pub fn save_settings_cmd(state: State<'_, StoreState>, settings: Settings) -> Result<(), String> {
    with_conn(&state, |conn| {
        store::save_settings_blocking(conn, &settings)?;
        // Keep the tray's volume copy in step with the settings the UI saves.
        store::save_volume_state(conn, settings.volume, settings.muted)
    })
}

/// Save favorites/recent/playlist buckets + meta in one call.
#[tauri::command]
pub fn save_collections_cmd(
    state: State<'_, StoreState>,
    favorites: Vec<SavedWallpaper>,
    recent: Vec<SavedWallpaper>,
    playlist: Vec<SavedWallpaper>,
    playlist_meta: PlaylistMeta,
) -> Result<(), String> {
    with_conn(&state, |conn| {
        store::save_bucket_blocking(conn, "favorites", &favorites)?;
        store::save_bucket_blocking(conn, "recent", &recent)?;
        store::save_bucket_blocking(conn, "playlist", &playlist)?;
        store::save_playlist_meta(conn, &playlist_meta)
    })
}

/// One-time migration: import localStorage settings when SQLite is still
/// empty (no row AND no buckets). Returns true when imported.
#[tauri::command]
pub fn import_legacy_settings(
    state: State<'_, StoreState>,
    settings: Settings,
    favorites: Vec<SavedWallpaper>,
    recent: Vec<SavedWallpaper>,
    playlist: Vec<SavedWallpaper>,
    playlist_meta: PlaylistMeta,
) -> Result<bool, String> {
    with_conn(&state, |conn| {
        let existing = store::load_settings_blocking(conn)?;
        let fav = store::load_bucket_blocking(conn, "favorites")?;
        // Detect "never saved": onboardingSeen=false default AND no row would
        // still return defaults, so check the raw row count instead.
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM settings WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap_or(0);
        if count > 0 || !fav.is_empty() {
            let _ = existing;
            return Ok(false);
        }
        store::save_settings_blocking(conn, &settings)?;
        store::save_bucket_blocking(conn, "favorites", &favorites)?;
        store::save_bucket_blocking(conn, "recent", &recent)?;
        store::save_bucket_blocking(conn, "playlist", &playlist)?;
        store::save_playlist_meta(conn, &playlist_meta)?;
        Ok(true)
    })
}
