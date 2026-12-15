import type { ScaleMode } from "./types";
import type { Language } from "./i18n";

export type { Language };

export type ThemeMode = "light" | "dark" | "system";
export type LibraryViewMode = "grid" | "list";

export interface SavedWallpaper {
  path: string;
  kind: string;
  title: string;
}

export interface ManagerSettings {
  language: Language;
  theme: ThemeMode;
  /** Hex accent colour. Empty means the built-in iris periwinkle (--primary). */
  accentColor: string;
  libraryPath: string;
  scale: ScaleMode;
  volume: number;
  muted: boolean;
  looping: boolean;
  rate: number;
  fpsCap: string;
  batteryFps: string;
  /** 0.5–1.0 render fraction. The window covers the output. */
  renderScale: number;
  /** On battery keep the last frame instead of lowering the frame rate. */
  batteryStatic: boolean;
  gpuPreference: "auto" | "discrete" | "integrated";
  pauseOnFullscreen: boolean;
  pauseOnGame: boolean;
  audioReactive: boolean;
  /** Let wallpapers react to the system mouse. */
  reactToMouse: boolean;
  /** Tint the window background with the wallpaper accent colour. */
  tintWithWallpaper: boolean;
  /** Check GitHub for a newer release once a day at startup. */
  checkForUpdates: boolean;
  /** First-run tour already shown (existing users default to true). */
  onboardingSeen: boolean;
  favorites: SavedWallpaper[];
  recent: SavedWallpaper[];
  playlist: SavedWallpaper[];
  playlistEnabled: boolean;
  playlistMinutes: number;
  playlistSeconds: number;
  shufflePlaylist: boolean;
  sidebarCollapsed: boolean;
  libraryViewMode: LibraryViewMode;
  /** Glass preset index 0-4 (design/tokens.json glassPresets). */
  glassPreset: number;
  /** Window glass opacity 0.15-0.85. */
  glassOpacity: number;
  /** Apply Mica/Acrylic window glass (off = solid colour). */
  acrylic: boolean;
}

/** Ready-made accent colours for the appearance section. */
export const ACCENT_PRESETS: { label: string; value: string }[] = [
  { label: "Furis", value: "" },
  { label: "Cobalt", value: "#2F6BFF" },
  { label: "Teal", value: "#0E9F8E" },
  { label: "Moss", value: "#4D7C0F" },
  { label: "Amber", value: "#C2701A" },
  { label: "Rose", value: "#D6426A" },
  { label: "Plum", value: "#8B5CF6" },
  { label: "Slate", value: "#64748B" },
];

export function isHexColour(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/** Default accent fill of the built-in Furis preset, matching `--primary` per theme. */
export function defaultAccentHex(dark: boolean): string {
  return dark ? "#8C90FF" : "#5558E0";
}

export type WindowFinish = "solid" | "frosted" | "acrylic";

export function finishFor(settings: Pick<ManagerSettings, "acrylic" | "glassOpacity">): WindowFinish {
  if (!settings.acrylic) return "solid";
  return settings.glassOpacity >= 0.8 ? "acrylic" : "frosted";
}

export function finishPatch(finish: WindowFinish): { acrylic: boolean; glassOpacity: number } {
  switch (finish) {
    case "solid":
      return { acrylic: false, glassOpacity: 0.8 };
    case "frosted":
      return { acrylic: true, glassOpacity: 0.62 };
    case "acrylic":
      return { acrylic: true, glassOpacity: 0.85 };
  }
}

function hexParts(hex: string): [number, number, number] | null {
  if (!isHexColour(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function toHex(parts: number[]): string {
  const body = parts
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"))
    .join("");
  return `#${body}`;
}

function channelLuminance(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const parts = hexParts(hex);
  if (!parts) return 0;
  const [r, g, b] = parts;
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const high = Math.max(first, second);
  const low = Math.min(first, second);
  return (high + 0.05) / (low + 0.05);
}

export function mixColour(from: string, to: string, weight: number): string {
  const a = hexParts(from);
  const b = hexParts(to);
  if (!a || !b) return from;
  return toHex(a.map((channel, index) => channel + (b[index]! - channel) * weight));
}

/**
 * The same accent, moved towards black or white until it reads as text on
 * `background`. A dark pick such as Slate or Forest stays readable this way.
 */
export function readableAccent(accent: string, background: string, minimum = 4.5): string {
  if (!hexParts(accent)) return accent;
  if (contrastRatio(accent, background) >= minimum) return accent;
  const towards = relativeLuminance(background) > 0.5 ? "#000000" : "#ffffff";
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixColour(accent, towards, step / 20);
    if (contrastRatio(candidate, background) >= minimum) return candidate;
  }
  return towards;
}

/** White or near-black, whichever reads better on a solid accent fill. */
export function onAccent(accent: string): string {
  return contrastRatio("#ffffff", accent) >= contrastRatio("#0b0d12", accent)
    ? "#ffffff"
    : "#0b0d12";
}

const KEY = "iris.settings.v1";

export const defaultSettings: ManagerSettings = {
  language: "en",
  theme: "system",
  accentColor: "",
  libraryPath: "",
  scale: "fill",
  volume: 1,
  muted: false,
  looping: true,
  rate: 1,
  fpsCap: "60",
  batteryFps: "15",
  renderScale: 1,
  batteryStatic: false,
  gpuPreference: "auto",
  pauseOnFullscreen: true,
  pauseOnGame: true,
  audioReactive: false,
  reactToMouse: true,
  tintWithWallpaper: false,
  checkForUpdates: true,
  onboardingSeen: false,
  favorites: [],
  recent: [],
  playlist: [],
  playlistEnabled: false,
  playlistMinutes: 30,
  playlistSeconds: 1800,
  shufflePlaylist: false,
  sidebarCollapsed: false,
  libraryViewMode: "grid",
  glassPreset: 4,
  glassOpacity: 0.8,
  acrylic: true,
};

export function rememberWallpaper(
  list: SavedWallpaper[],
  item: SavedWallpaper,
  limit: number,
): SavedWallpaper[] {
  const next = [item, ...list.filter((entry) => entry.path !== item.path)];
  return next.slice(0, limit);
}

export function toggleSaved(list: SavedWallpaper[], item: SavedWallpaper): SavedWallpaper[] {
  if (list.some((entry) => entry.path === item.path)) {
    return list.filter((entry) => entry.path !== item.path);
  }
  return [...list, item];
}

export function loadSettings(): ManagerSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSettings;
    return sanitizeSettings(JSON.parse(raw) as unknown);
  } catch {
    return defaultSettings;
  }
}

/**
 * Validate a stored settings value field by field. Each field is checked
 * on its own type and range; a field of the wrong shape falls back to
 * that field's default instead of spreading over the defaults, so one
 * corrupt value can never crash the manager later. Exported for tests.
 */
export function sanitizeSettings(parsed: unknown): ManagerSettings {
  const src: Record<string, unknown> =
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const next: ManagerSettings = { ...defaultSettings };
  const str = (key: string): string | undefined =>
    typeof src[key] === "string" ? (src[key] as string) : undefined;
  const bool = (key: string): boolean | undefined =>
    typeof src[key] === "boolean" ? (src[key] as boolean) : undefined;
  const num = (key: string): number | undefined =>
    typeof src[key] === "number" && Number.isFinite(src[key] as number)
      ? (src[key] as number)
      : undefined;
  const list = (key: string): SavedWallpaper[] | undefined => {
    if (!Array.isArray(src[key])) return undefined;
    return (src[key] as unknown[]).filter(
      (entry): entry is SavedWallpaper =>
        entry !== null &&
        typeof entry === "object" &&
        typeof (entry as SavedWallpaper).path === "string" &&
        typeof (entry as SavedWallpaper).kind === "string",
    );
  };

  const language = str("language");
  if (language === "en" || language === "th") next.language = language;
  const theme = str("theme");
  if (theme === "light" || theme === "dark" || theme === "system") next.theme = theme;
  const accent = str("accentColor");
  if (accent !== undefined) next.accentColor = accent && isHexColour(accent) ? accent : "";
  const libraryPath = str("libraryPath");
  if (libraryPath !== undefined) next.libraryPath = libraryPath;
  const scale = str("scale");
  if (scale === "fill" || scale === "fit" || scale === "stretch" || scale === "center") {
    next.scale = scale as ScaleMode;
  }
  const volume = num("volume");
  if (volume !== undefined && volume >= 0 && volume <= 1) next.volume = volume;
  const muted = bool("muted");
  if (muted !== undefined) next.muted = muted;
  const looping = bool("looping");
  if (looping !== undefined) next.looping = looping;
  const rate = num("rate");
  if (rate !== undefined && rate > 0 && rate <= 8) next.rate = rate;
  const fpsCap = str("fpsCap");
  if (fpsCap !== undefined && (fpsCap === "" || /^\d+$/.test(fpsCap))) next.fpsCap = fpsCap;
  const batteryFps = str("batteryFps");
  if (batteryFps !== undefined && (batteryFps === "" || /^\d+$/.test(batteryFps))) {
    next.batteryFps = batteryFps;
  }
  const renderScale = num("renderScale");
  if (renderScale !== undefined && renderScale >= 0.5 && renderScale <= 1) {
    next.renderScale = renderScale;
  }
  const batteryStatic = bool("batteryStatic");
  if (batteryStatic !== undefined) next.batteryStatic = batteryStatic;
  const gpu = str("gpuPreference");
  if (gpu === "auto" || gpu === "discrete" || gpu === "integrated") next.gpuPreference = gpu;
  const pauseOnFullscreen = bool("pauseOnFullscreen");
  if (pauseOnFullscreen !== undefined) next.pauseOnFullscreen = pauseOnFullscreen;
  const pauseOnGame = bool("pauseOnGame");
  if (pauseOnGame !== undefined) next.pauseOnGame = pauseOnGame;
  const audioReactive = bool("audioReactive");
  if (audioReactive !== undefined) next.audioReactive = audioReactive;
  const reactToMouse = bool("reactToMouse");
  if (reactToMouse !== undefined) next.reactToMouse = reactToMouse;
  const tint = bool("tintWithWallpaper");
  if (tint !== undefined) next.tintWithWallpaper = tint;
  const checkForUpdates = bool("checkForUpdates");
  if (checkForUpdates !== undefined) next.checkForUpdates = checkForUpdates;
  // Existing users already have settings saved, so a missing or corrupt
  // flag means the tour was already handled: never show it again.
  const onboardingSeen = bool("onboardingSeen");
  next.onboardingSeen = onboardingSeen ?? true;
  const favorites = list("favorites");
  if (favorites !== undefined) next.favorites = favorites;
  const recent = list("recent");
  if (recent !== undefined) next.recent = recent;
  const playlist = list("playlist");
  if (playlist !== undefined) next.playlist = playlist;
  const playlistEnabled = bool("playlistEnabled");
  if (playlistEnabled !== undefined) next.playlistEnabled = playlistEnabled;
  const playlistMinutes = num("playlistMinutes");
  if (playlistMinutes !== undefined && playlistMinutes >= 1) {
    next.playlistMinutes = playlistMinutes;
  }
  const playlistSeconds = num("playlistSeconds");
  next.playlistSeconds =
    playlistSeconds !== undefined && playlistSeconds >= 5
      ? playlistSeconds
      : next.playlistMinutes * 60;
  const shufflePlaylist = bool("shufflePlaylist");
  if (shufflePlaylist !== undefined) next.shufflePlaylist = shufflePlaylist;
  const sidebarCollapsed = bool("sidebarCollapsed");
  if (sidebarCollapsed !== undefined) next.sidebarCollapsed = sidebarCollapsed;
  const viewMode = str("libraryViewMode");
  if (viewMode === "grid" || viewMode === "list") next.libraryViewMode = viewMode;
  const glassPreset = num("glassPreset");
  if (glassPreset !== undefined && Number.isInteger(glassPreset) && glassPreset >= 0 && glassPreset <= 4) {
    next.glassPreset = glassPreset;
  }
  const glassOpacity = num("glassOpacity");
  if (glassOpacity !== undefined && glassOpacity >= 0.15 && glassOpacity <= 0.85) {
    next.glassOpacity = glassOpacity;
  }
  const acrylic = bool("acrylic");
  if (acrylic !== undefined) next.acrylic = acrylic;
  return next;
}

/** Glass presets from design/tokens.json (spek v2.0 section 3). */
export interface GlassPresetDef {
  name: string;
  tintBase: string;
  alpha: number;
  accent: string;
  onAccent: string;
  borderGlass: string;
}

export const GLASS_PRESETS: GlassPresetDef[] = [
  { name: "Sakura Glass", tintBase: "#26121E", alpha: 0.74, accent: "#FB7185", onAccent: "#2A0813", borderGlass: "rgba(251,113,133,0.18)" },
  { name: "Aurora Violet", tintBase: "#141224", alpha: 0.76, accent: "#A78BFA", onAccent: "#120B29", borderGlass: "rgba(167,139,250,0.16)" },
  { name: "Ocean Mist", tintBase: "#0E1C28", alpha: 0.76, accent: "#38BDF8", onAccent: "#082032", borderGlass: "rgba(56,189,248,0.16)" },
  { name: "Mint Breeze", tintBase: "#0C201B", alpha: 0.76, accent: "#34D399", onAccent: "#052E16", borderGlass: "rgba(52,211,153,0.16)" },
  { name: "Obsidian Frost", tintBase: "#0C0E13", alpha: 0.8, accent: "#E2E8F0", onAccent: "#0F172A", borderGlass: "rgba(255,255,255,0.12)" },
];
