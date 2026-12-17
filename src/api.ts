import { invoke } from "@tauri-apps/api/core";
import type { ManagerSettings, SavedWallpaper } from "./settings";
import type {
  DaemonStatus,
  ExtensionStatus,
  Inspection,
  LibraryListing,
  MonitorInfo,
  MonitorTarget,
  TelemetryReport,
  WallpaperConfig,
  ImportedMedia,
  PlaylistStatus,
} from "./types";

export function allowMediaPath(path: string): Promise<void> {
  return invoke("allow_media_path", { path });
}

export function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error && err.message) return err.message;
  return "Request failed";
}

export function fetchMonitors(): Promise<MonitorInfo[]> {
  return invoke<MonitorInfo[]>("get_system_monitors");
}

export function fetchTelemetry(): Promise<TelemetryReport> {
  return invoke<TelemetryReport>("get_telemetry_command");
}

export function fetchStatus(): Promise<DaemonStatus> {
  return invoke<DaemonStatus>("get_wallpaper_status");
}

export function applyWallpaper(
  target: MonitorTarget,
  config: WallpaperConfig,
): Promise<void> {
  return invoke("apply_wallpaper_command", { target, config });
}

export function clearWallpaper(target: MonitorTarget): Promise<void> {
  return invoke("clear_wallpaper_command", { target });
}

export function setPaused(target: MonitorTarget, paused: boolean): Promise<void> {
  return invoke("set_paused_command", { target, paused });
}

export function setAudio(
  target: MonitorTarget,
  muted: boolean | null,
  volume: number | null,
): Promise<void> {
  return invoke("set_audio_command", { target, muted, volume });
}

export function setPointer(x: number, y: number): Promise<void> {
  return invoke("set_pointer_command", { x, y });
}

export function setPlaylist(
  target: MonitorTarget,
  items: WallpaperConfig[],
  intervalSecs: number,
  shuffle: boolean,
  enabled: boolean,
): Promise<PlaylistStatus> {
  return invoke<PlaylistStatus>("set_playlist_command", {
    target,
    items,
    intervalSecs,
    shuffle,
    enabled,
  });
}

export function advancePlaylist(): Promise<PlaylistStatus> {
  return invoke<PlaylistStatus>("advance_playlist_command");
}

export function getPlaylist(): Promise<PlaylistStatus> {
  return invoke<PlaylistStatus>("get_playlist_command");
}

export function inspectPackage(path: string): Promise<Inspection> {
  return invoke<Inspection>("inspect_wallpaper_package", { path });
}

export function listLibrary(path: string): Promise<LibraryListing> {
  return invoke<LibraryListing>("list_library", { path });
}

export function defaultLibraryPath(): Promise<string> {
  return invoke<string>("default_library_path");
}

export function daemonLogDir(): Promise<string> {
  return invoke<string>("daemon_log_dir");
}

/** Latest release tag newer than this build, or null. Silent when offline. */
export function checkLatestRelease(): Promise<string | null> {
  return invoke<string | null>("check_latest_release");
}

export interface UpdateOutcome {
  method: "installer-started" | "opened";
  path: string;
}

/** Download, verify, and start the newest release installer. */
export function installUpdate(): Promise<UpdateOutcome> {
  return invoke<UpdateOutcome>("install_update");
}

export interface LibraryThumb {
  path: string;
  preview_data_url: string | null;
}

export function libraryThumbnails(paths: string[]): Promise<LibraryThumb[]> {
  return invoke<LibraryThumb[]>("library_thumbnails", { paths });
}

export function ensureDaemon(): Promise<void> {
  return invoke("ensure_daemon");
}

export function shutdownDaemon(): Promise<void> {
  return invoke("shutdown_daemon");
}

export function autostartStatus(): Promise<boolean> {
  return invoke<boolean>("autostart_status");
}

export function setAutostart(enabled: boolean): Promise<void> {
  return invoke("set_autostart", { enabled });
}

export function importMediaFiles(paths: string[], libraryPath: string): Promise<string[]> {
  return invoke<string[]>("import_media_files", { paths, libraryPath });
}

export function safeModeStatus(): Promise<boolean> {
  return invoke<boolean>("safe_mode_status");
}

export function retrySafeMode(): Promise<void> {
  return invoke<void>("retry_safe_mode");
}

export interface WorkshopCatalogItem {
  id?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  url: string;
  bytes?: number;
  sha256: string;
}

export function workshopCatalog(url: string): Promise<{ items?: WorkshopCatalogItem[] }> {
  return invoke<{ items?: WorkshopCatalogItem[] }>("workshop_catalog", { url });
}

export interface InstalledWorkshopItem {
  id: string;
  title: string;
  path: string;
  url: string;
  sha256: string;
  bytes: number;
}

export function workshopInstall(
  url: string,
  sha256: string,
  id?: string,
  title?: string,
): Promise<ImportedMedia> {
  return invoke<ImportedMedia>("workshop_install", {
    url,
    sha256,
    id: id ?? null,
    title: title ?? null,
  });
}

export function workshopInstalled(): Promise<InstalledWorkshopItem[]> {
  return invoke<InstalledWorkshopItem[]>("workshop_installed");
}

export function workshopUninstall(path: string): Promise<void> {
  return invoke<void>("workshop_uninstall", { path });
}

export function importMediaUrl(url: string): Promise<ImportedMedia> {
  return invoke<ImportedMedia>("import_media_url", { url });
}

export function gnomeExtensionStatus(): Promise<ExtensionStatus> {
  return invoke<ExtensionStatus>("gnome_extension_status");
}

export function installGnomeExtension(): Promise<ExtensionStatus> {
  return invoke<ExtensionStatus>("install_gnome_extension");
}

/* ------------- SQLite persistence (Tauri Rust store) ------------- */

export interface ManagerPersisted {
  settings: ManagerSettings;
  favorites: SavedWallpaper[];
  recent: SavedWallpaper[];
  playlist: SavedWallpaper[];
  playlistMeta: {
    enabled: boolean;
    minutes: number;
    seconds: number;
    shuffle: boolean;
  };
}

/** Settings fields the Rust store owns (mirrors store::Settings). */
export type PersistedSettings = Omit<ManagerSettings, "favorites" | "recent" | "playlist"> & {
  favorites?: SavedWallpaper[];
  recent?: SavedWallpaper[];
  playlist?: SavedWallpaper[];
};

export function loadManagerState(): Promise<ManagerPersisted> {
  return invoke<ManagerPersisted>("load_manager_state");
}

export function saveSettingsCmd(settings: ManagerSettings): Promise<void> {
  const { favorites: _f, recent: _r, playlist: _p, ...rest } = settings;
  return invoke("save_settings_cmd", { settings: rest });
}

export function saveCollectionsCmd(
  favorites: SavedWallpaper[],
  recent: SavedWallpaper[],
  playlist: SavedWallpaper[],
  playlistMeta: ManagerPersisted["playlistMeta"],
): Promise<void> {
  return invoke("save_collections_cmd", {
    favorites,
    recent,
    playlist,
    playlistMeta,
  });
}

export function importLegacySettings(
  settings: ManagerSettings,
  favorites: SavedWallpaper[],
  recent: SavedWallpaper[],
  playlist: SavedWallpaper[],
  playlistMeta: ManagerPersisted["playlistMeta"],
): Promise<boolean> {
  const { favorites: _f, recent: _r, playlist: _p, ...rest } = settings;
  return invoke<boolean>("import_legacy_settings", {
    settings: rest,
    favorites,
    recent,
    playlist,
    playlistMeta,
  });
}

/** Apply Mica/Acrylic window glass. Returns true when glass was applied. */
export function setWindowGlass(
  preset: number,
  opacity: number,
  dark: boolean,
  enabled: boolean,
): Promise<boolean> {
  return invoke<boolean>("set_window_glass", { preset, opacity, dark, enabled }).catch(() => false);
}
