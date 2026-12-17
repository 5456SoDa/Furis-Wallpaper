import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  advancePlaylist,
  checkLatestRelease,
  errorText,
  getPlaylist,
  inspectPackage,
  installUpdate,
  loadManagerState,
  saveCollectionsCmd,
  saveSettingsCmd,
  setAudio,
  setPlaylist,
  setPointer,
  setWindowGlass,
} from "./api";
import { DisplaySelector } from "./components/DisplaySelector";
import { DropOverlay } from "./components/DropOverlay";
import { ImportLink } from "./components/ImportLink";
import { InspectorPanel } from "./components/InspectorPanel";
import { LibraryView } from "./components/LibraryView";
import { NowPlayingBar } from "./components/NowPlayingBar";
import { OnboardingModal } from "./components/OnboardingModal";
import { PlaylistPanel } from "./components/PlaylistPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { Sidebar } from "./components/Sidebar";
import { ToastStack } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { Button, ErrorBanner } from "./components/ui/Primitives";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useDaemonPolling } from "./hooks/useDaemonStore";
import { useFocusTrap } from "./hooks/useFocusTrap";
import { useWallpaper } from "./hooks/useWallpaper";
import { TitleBar } from "./components/TitleBar";
import { useDaemonStore, useSettingsStore, useToastStore, useUiStore } from "./store";
import { t } from "./i18n";
import {
  GLASS_PRESETS,
  isHexColour,
  loadSettings,
  mixColour,
  onAccent,
  readableAccent,
  rememberWallpaper,
  toggleSaved,
  type ManagerSettings,
  type SavedWallpaper,
  type ThemeMode,
} from "./settings";
import type {
  Inspection,
  MonitorTarget,
  PageId,
  PlaylistStatus,
  WallpaperConfig,
} from "./types";
import {
  isPlayableKind,
  sourceFor,
  targetLabel,
  wallpaperForTarget,
} from "./types";

const PAGE_SHORTCUTS: PageId[] = ["library", "displays", "playlist", "import", "settings"];

// A still image or a scene does not read the mute flag. Only a video or a GIF
// page carries its own volume, so only those need a reload to change it.
function needsReloadForAudio(kind: string, path: string): boolean {
  return kind === "video" || (kind === "image" && /\.gif$/i.test(path));
}

function savedFromInspection(item: { path: string; kind: string; title: string }): SavedWallpaper {
  return { path: item.path, kind: item.kind, title: item.title || item.path };
}

function App() {
  const { refresh: daemonRefresh, reconnect, stop: daemonStop } = useDaemonPolling();
  const monitors = useDaemonStore((s) => s.monitors);
  const wallpapers = useDaemonStore((s) => s.wallpapers);
  const telemetry = useDaemonStore((s) => s.telemetry);
  const cpuHistory = useDaemonStore((s) => s.cpuHistory);
  const daemonRunning = useDaemonStore((s) => s.running);
  const daemonLoading = useDaemonStore((s) => s.loading);
  const daemonReconnecting = useDaemonStore((s) => s.reconnecting);
  const daemonError = useDaemonStore((s) => s.error);
  const daemon = {
    monitors, wallpapers, telemetry, cpuHistory,
    running: daemonRunning, loading: daemonLoading, reconnecting: daemonReconnecting, error: daemonError,
    refresh: daemonRefresh, reconnect, stop: daemonStop,
  };
  const wallpaper = useWallpaper();
  const toasts = useToastStore();
  const page = useUiStore((s) => s.page);
  const setPage = useUiStore((s) => s.setPage);
  const mainRef = useRef<HTMLElement>(null);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const shortcutsOpen = useUiStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
  const setDetailOpenStore = useUiStore((s) => s.setDetailOpen);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const updateInstallingRef = useRef(false);
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [safeMode, setSafeMode] = useState(false);

  // The manager watchdog can put the engine in Safe Mode. Show a banner with
  // a Try again button while that flag is set.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const { safeModeStatus } = await import("./api");
        const active = await safeModeStatus();
        if (!cancelled) setSafeMode(active);
      } catch {
        // Manager bridge is not ready yet.
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const settings = useSettingsStore((s) => s.settings);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const hydrated = useSettingsStore((s) => s.hydrated);
  const setHydrated = useSettingsStore((s) => s.setHydrated);
  const scope = useUiStore((s) => s.scope);
  const setScope = useUiStore((s) => s.setScope);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const detailOpen = useUiStore((s) => s.detailOpen);
  const setDetailOpen = setDetailOpenStore;
  const lastCardRef = useRef<Element | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(drawerRef, detailOpen);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);

  const pointerAt = useRef(0);
  const playlistCurrentRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const daemonRef = useRef(daemon);
  daemonRef.current = daemon;

  // Hydrate from SQLite once; import legacy localStorage on first launch.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const persisted = await loadManagerState();
        if (cancelled) return;
        const hasRow = persisted.settings.onboardingSeen || persisted.favorites.length > 0 || persisted.playlist.length > 0 || persisted.recent.length > 0;
        if (!hasRow) {
          const legacy = loadSettings();
          try {
            const { importLegacySettings } = await import("./api");
            await importLegacySettings(legacy, legacy.favorites, legacy.recent, legacy.playlist, {
              enabled: legacy.playlistEnabled,
              minutes: legacy.playlistMinutes,
              seconds: legacy.playlistSeconds,
              shuffle: legacy.shufflePlaylist,
            });
            if (!cancelled) setSettings(legacy);
          } catch {
            if (!cancelled) setSettings(legacy);
          }
        } else {
          setSettings({
            ...persisted.settings,
            favorites: persisted.favorites,
            recent: persisted.recent,
            playlist: persisted.playlist,
            playlistEnabled: persisted.playlistMeta.enabled,
            playlistMinutes: persisted.playlistMeta.minutes,
            playlistSeconds: persisted.playlistMeta.seconds,
            shufflePlaylist: persisted.playlistMeta.shuffle,
          });
        }
      } catch {
        if (!cancelled) setSettings(loadSettings());
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [setSettings, setHydrated]);

  // The tray menu can change mute from outside the window; reload settings
  // when it does so the UI shows the same state.
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("furis://settings-changed", async () => {
          try {
            const persisted = await loadManagerState();
            if (cancelled) return;
            useSettingsStore.getState().setSettings({
              ...persisted.settings,
              favorites: persisted.favorites,
              recent: persisted.recent,
              playlist: persisted.playlist,
              playlistEnabled: persisted.playlistMeta.enabled,
              playlistMinutes: persisted.playlistMeta.minutes,
              playlistSeconds: persisted.playlistMeta.seconds,
              shufflePlaylist: persisted.playlistMeta.shuffle,
            });
          } catch {
            // Keep the current settings when the store cannot be read.
          }
        }),
      )
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // Persist to SQLite (debounced) once hydrated. localStorage is no longer
  // written for settings; it only holds the first-launch import source.
  useEffect(() => {
    if (!hydrated) return;
    const id = window.setTimeout(() => {
      void saveSettingsCmd(settings).catch(() => {});
      void saveCollectionsCmd(settings.favorites, settings.recent, settings.playlist, {
        enabled: settings.playlistEnabled,
        minutes: settings.playlistMinutes,
        seconds: settings.playlistSeconds,
        shuffle: settings.shufflePlaylist,
      }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(id);
  }, [hydrated, settings]);

  // Window glass (Mica/Acrylic) from the chosen preset + matching CSS tint.
  useEffect(() => {
    if (!hydrated) return;
    void setWindowGlass(settings.glassPreset, settings.glassOpacity, true, settings.acrylic);
    const preset = GLASS_PRESETS[settings.glassPreset] ?? GLASS_PRESETS[4];
    const root = document.documentElement;
    if (preset && settings.acrylic) {
      const hex = preset.tintBase;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      root.style.setProperty("--glass-tint", `rgba(${r}, ${g}, ${b}, ${settings.glassOpacity})`);
      root.style.setProperty("--glass-border-token", preset.borderGlass);
      root.style.setProperty("--border-glass", preset.borderGlass);
    } else {
      root.style.removeProperty("--glass-tint");
      root.style.removeProperty("--glass-border-token");
      root.style.removeProperty("--border-glass");
    }
  }, [hydrated, settings.glassPreset, settings.glassOpacity, settings.acrylic]);

  // Check for a newer release at most once a day, silent when offline.
  useEffect(() => {
    if (!settings.checkForUpdates) return;
    const KEY = "iris.updatecheck.v1";
    try {
      const raw = localStorage.getItem(KEY);
      const last = raw ? Number(raw) : 0;
      if (Number.isFinite(last) && Date.now() - last < 86_400_000) return;
    } catch {
      // Storage unavailable: fall through and check.
    }
    try {
      const raw = localStorage.getItem(KEY);
      const last = raw ? Number(raw) : 0;
      if (Number.isFinite(last) && Date.now() - last < 86_400_000) return;
    } catch {
      // Storage unavailable: fall through and check.
    }
    let cancelled = false;
    void checkLatestRelease()
      .then((tag) => {
        // Stamp only after the check worked: an offline launch must retry
        // next time instead of waiting a full day.
        try {
          localStorage.setItem(KEY, String(Date.now()));
        } catch {
          // Ignore storage failures.
        }
        if (!cancelled && tag) setLatestVersion(tag);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings.checkForUpdates]);

  const handleInstallUpdate = useCallback(async () => {
    if (updateInstallingRef.current) return;
    updateInstallingRef.current = true;
    setUpdateInstalling(true);
    try {
      const outcome = await installUpdate();
      toasts.push(
        "success",
        outcome.method === "opened"
          ? t(settingsRef.current.language, "update.opened")
          : t(settingsRef.current.language, "update.started"),
      );
    } catch (err) {
      toasts.push(
        "error",
        t(settingsRef.current.language, "update.installFailed"),
        errorText(err),
      );
    } finally {
      updateInstallingRef.current = false;
      setUpdateInstalling(false);
    }
  }, [toasts]);

  // Mean colour reported by the daemon for the active wallpaper.
  // Web wallpapers report none, so the chosen accent is used instead.
  const daemonTint = useMemo(() => {
    const rows = daemon.wallpapers;
    const row =
      rows.find((r) => r.accent_hex) ??
      rows.find((r) => r.state === "playing") ??
      rows[0];
    return row?.accent_hex ?? null;
  }, [daemon.wallpapers]);

  // Warn once per wallpaper that transitions to failed.
  const failedToastRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const row of daemon.wallpapers) {
      const key = `${row.id}|${row.message ?? ""}`;
      if (row.state === "failed" && !failedToastRef.current.has(key)) {
        failedToastRef.current.add(key);
        toasts.push(
          "error",
          t(settingsRef.current.language, "app.wallpaperFailedToast"),
          row.message ?? t(settingsRef.current.language, "app.wallpaperFailedHint"),
        );
      }
    }
    const live = new Set(
      daemon.wallpapers
        .filter((row) => row.state === "failed")
        .map((row) => `${row.id}|${row.message ?? ""}`),
    );
    for (const key of [...failedToastRef.current]) {
      if (!live.has(key)) failedToastRef.current.delete(key);
    }
  }, [daemon.wallpapers, toasts]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.language;
    const setDark = (dark: boolean) => {
      root.classList.toggle("dark", dark);
      root.dataset.theme = dark ? "dark" : "light";
    };
    if (settings.theme === "dark") { setDark(true); return; }
    if (settings.theme === "light") { setDark(false); return; }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setDark(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [settings.theme, settings.language]);

  // The accent lives in CSS variables, so one override restyles every control.
  // Labels use `--primary-ink`: the accent moved until it reads on the current
  // theme, so a dark pick cannot make text hard to read.
  useEffect(() => {
    const root = document.documentElement;
    const accent = settings.accentColor;
    const derived = [
      "--primary",
      "--primary-hover",
      "--primary-tint",
      "--primary-ink",
      "--primary-foreground",
      "--ring",
      "--accent",
      "--accent-foreground",
    ];

    const apply = () => {
      if (!isHexColour(accent)) {
        for (const name of derived) root.style.removeProperty(name);
        if (settings.tintWithWallpaper && daemonTint && isHexColour(daemonTint)) {
          root.style.setProperty("--wallpaper-tint", `color-mix(in oklab, ${daemonTint} 8%, transparent)`);
        } else {
          root.style.removeProperty("--wallpaper-tint");
        }
        return;
      }
      const dark = root.classList.contains("dark");
      const surface = dark ? "#101218" : "#FBFAF7";
      const ink = readableAccent(accent, surface);
      root.style.setProperty("--primary", accent);
      root.style.setProperty(
        "--primary-hover",
        mixColour(accent, dark ? "#ffffff" : "#000000", 0.15),
      );
      root.style.setProperty(
        "--primary-tint",
        `color-mix(in oklab, ${accent} ${dark ? 18 : 14}%, transparent)`,
      );
      root.style.setProperty("--primary-ink", ink);
      root.style.setProperty("--primary-foreground", onAccent(accent));
      root.style.setProperty("--ring", ink);
      root.style.setProperty("--accent", `color-mix(in oklab, ${accent} 16%, transparent)`);
      root.style.setProperty("--accent-foreground", ink);
      if (settings.tintWithWallpaper) {
        const tintSource =
          daemonTint && isHexColour(daemonTint) ? daemonTint : accent;
        root.style.setProperty("--wallpaper-tint", `color-mix(in oklab, ${tintSource} 8%, transparent)`);
      } else {
        root.style.removeProperty("--wallpaper-tint");
      }
    };

    apply();
    if (settings.theme !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [settings.accentColor, settings.theme, settings.tintWithWallpaper, daemonTint]);

  const updateSettings = useCallback((partial: Partial<ManagerSettings>) => {
    useSettingsStore.getState().patchSettings(partial);
  }, []);

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ["system", "light", "dark"];
    const current = useSettingsStore.getState().settings;
    const idx = order.indexOf(current.theme);
    const next = order[(idx + 1) % order.length] ?? "system";
    useSettingsStore.getState().patchSettings({ theme: next });
  }, []);

  const buildConfig = useCallback(
    (
      item: SavedWallpaper,
      target: MonitorTarget,
      active: ManagerSettings,
    ): WallpaperConfig | null => {
      const source = sourceFor(item.kind, item.path);
      if (!source) return null;
      return {
        id: `local:${item.path}`,
        source,
        target,
        playback: { rate: active.rate, looping: active.looping, muted: active.muted },
        audio_reactive: active.audioReactive,
        volume: active.volume,
        // No frame cap: a video plays at its own frame rate, and the
        // renderer paces scenes at their own speed.
        fps_cap: null,
        scale: active.scale,
        pause_on_fullscreen: active.pauseOnFullscreen,
        pause_on_game: active.pauseOnGame,
        react_to_mouse: active.reactToMouse,
        battery_fps: null,
        render_scale: active.renderScale,
        battery_static: active.batteryStatic,
        gpu_preference: active.gpuPreference,
      };
    },
    [],
  );

  const applySaved = useCallback(
    async (
      item: SavedWallpaper,
      target: MonitorTarget = scopeRef.current,
      active: ManagerSettings = settingsRef.current,
    ) => {
      let config: WallpaperConfig | null;
      try {
        config = buildConfig(item, target, active);
      } catch (err) {
        toasts.push("error", errorText(err));
        return;
      }
      if (!config) {
        toasts.push("error", t(settingsRef.current.language, "app.unsupported"), t(settingsRef.current.language, "app.unsupportedHint"));
        return;
      }

      useSettingsStore.getState().patchSettings({
        recent: rememberWallpaper(useSettingsStore.getState().settings.recent, item, 12),
      });

      try {
        await wallpaper.apply(target, config);
        await daemon.refresh();
        toasts.push(
          "success",
          t(settingsRef.current.language, "app.applied"),
          `${item.title} ${t(settingsRef.current.language, "app.onTarget", { target: targetLabel(target, settingsRef.current.language, daemonRef.current.monitors) })}`,
        );
      } catch (err) {
        toasts.push("error", t(settingsRef.current.language, "app.applyFailed"), errorText(err));
      }
    },
    [buildConfig, daemon, toasts, wallpaper],
  );

  const applyOne = useCallback(
    async (item: SavedWallpaper, target?: MonitorTarget) => {
      useSettingsStore.getState().patchSettings({ playlistEnabled: false });
      await applySaved(item, target);
    },
    [applySaved],
  );

  const onApplyInspected = useCallback(async () => {
    if (!inspection) {
      toasts.push("info", t(settingsRef.current.language, "app.selectFirst"));
      return;
    }
    if (!isPlayableKind(inspection.kind)) {
      toasts.push("info", t(settingsRef.current.language, "app.openFolderPlayable"));
      return;
    }
    await applyOne(savedFromInspection(inspection));
  }, [applyOne, inspection, toasts]);

  // The daemon owns the playlist timer; the UI only asks it to advance and
  // polls its status for the visible countdown.
  const playNext = useCallback(async () => {
    if (settingsRef.current.playlist.length === 0) return;
    try {
      await advancePlaylist();
      await daemon.refresh();
    } catch (err) {
      toasts.push("error", t(settingsRef.current.language, "app.playlistAdvanceFailed"), errorText(err));
    }
  }, [daemon, toasts]);

  // Push the current playlist (with playback settings baked into each item)
  // to the daemon whenever it or the target scope changes.
  useEffect(() => {
    if (!daemon.running) return;
    const intervalSec = Math.max(
      5,
      settings.playlistSeconds || settings.playlistMinutes * 60,
    );
    const items: WallpaperConfig[] = [];
    for (const item of settings.playlist) {
      try {
        const config = buildConfig(item, scope, settings);
        if (config) items.push(config);
      } catch {
        // Skip items whose saved FPS values are invalid.
      }
    }
    let cancelled = false;
    void setPlaylist(scope, items, intervalSec, settings.shufflePlaylist, settings.playlistEnabled)
      .then((status: PlaylistStatus) => {
        if (cancelled) return;
        playlistCurrentRef.current = status.current_id;
        setCountdownSeconds(status.next_in_secs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    buildConfig,
    daemon.running,
    scope,
    settings.playlist,
    settings.playlistEnabled,
    settings.playlistSeconds,
    settings.playlistMinutes,
    settings.shufflePlaylist,
    settings.rate,
    settings.looping,
    settings.muted,
    settings.volume,
    settings.scale,
    settings.pauseOnFullscreen,
    settings.pauseOnGame,
    settings.reactToMouse,
    settings.renderScale,
    settings.batteryStatic,
    settings.gpuPreference,
    settings.audioReactive,
  ]);

  // Poll the daemon playlist status for the countdown display.
  useEffect(() => {
    if (!daemonRunning || !settings.playlistEnabled || settings.playlist.length === 0) {
      setCountdownSeconds(null);
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const poll = async () => {
      // Skip while hidden or while the previous call is still out: a slow
      // daemon must not pile up overlapping polls.
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const status = await getPlaylist();
        if (cancelled) return;
        setCountdownSeconds(status.next_in_secs);
        if (status.current_id !== playlistCurrentRef.current) {
          playlistCurrentRef.current = status.current_id;
          await daemonRefresh();
        }
      } catch {
        // Daemon went away; the offline banner already explains it.
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [daemonRefresh, daemonRunning, settings.playlistEnabled, settings.playlist.length]);

  const handlePauseTarget = useCallback(
    async (target: MonitorTarget, paused: boolean) => {
      try {
        await wallpaper.pause(target, paused);
        await daemon.refresh();
        toasts.push(
          "info",
          paused ? t(settings.language, "app.pausedToast") : t(settings.language, "app.resumedToast"),
          targetLabel(target, settings.language, monitors),
        );
      } catch (err) {
        toasts.push(
          "error",
          paused ? t(settings.language, "app.pauseFailed") : t(settings.language, "app.resumeFailed"),
          errorText(err),
        );
      }
    },
    [daemon, monitors, toasts, wallpaper],
  );

  const handleClearTarget = useCallback(
    async (target: MonitorTarget) => {
      try {
        await wallpaper.clear(target);
        await daemon.refresh();
        toasts.push("info", t(settings.language, "app.clearedToast"), targetLabel(target, settings.language, monitors));
      } catch (err) {
        toasts.push("error", t(settings.language, "app.clearFailed"), errorText(err));
      }
    },
    [daemon, monitors, toasts, wallpaper],
  );

  const handleDropPaths = useCallback(
    async (paths: string[]) => {
      const first = paths[0];
      if (!first) return;
      const mediaPattern = /\.(mp4|webm|mkv|mov|gif|png|jpe?g|webp|bmp)$/i;
      const media = paths.filter((path) => mediaPattern.test(path));
      if (media.length > 0) {
        try {
          const { defaultLibraryPath, importMediaFiles } = await import("./api");
          const library = settings.libraryPath.trim() || (await defaultLibraryPath());
          if (!library) throw new Error("No library folder");
          const added = await importMediaFiles(media, library);
          if (!settings.libraryPath.trim()) updateSettings({ libraryPath: library });
          if (added.length > 0) {
            setPage("library");
            setLibraryRefresh((n) => n + 1);
            toasts.push("success", t(settings.language, "app.droppedAdded"), String(added.length));
          }
        } catch (err) {
          toasts.push("error", t(settings.language, "app.droppedFailed"), errorText(err));
        }
        return;
      }
      try {
        const info = await inspectPackage(first);
        setInspection(info);
        setPage("library");
        toasts.push("success", t(settings.language, "app.droppedLoaded"), info.title);
      } catch (err) {
        toasts.push("error", t(settings.language, "app.droppedFailed"), errorText(err));
      }
    },
    [settings.language, settings.libraryPath, toasts, updateSettings],
  );

  const [displayThumbs, setDisplayThumbs] = useState<Record<string, string>>({});
  // The effect below only depends on daemon.wallpapers; state read through a
  // ref stays current so already-loaded thumbs are not fetched again.
  const displayThumbsRef = useRef<Record<string, string>>({});
  const thumbTriedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const paths = Array.from(new Set(daemon.wallpapers.map((r) => (r.id.startsWith("local:") ? r.id.slice(6) : r.id))));
    const missing = paths.filter(
      (p) => !displayThumbsRef.current[p] && !thumbTriedRef.current.has(p),
    );
    if (!missing.length) return;
    for (const path of missing) thumbTriedRef.current.add(path);
    let cancelled = false;
    void import("./api")
      .then(({ libraryThumbnails }) => libraryThumbnails(missing.slice(0, 48)))
      .then((rows) => {
        if (cancelled) return;
        setDisplayThumbs((prev) => {
          const next = { ...prev };
          for (const row of rows) if (row.preview_data_url) next[row.path] = row.preview_data_url;
          displayThumbsRef.current = next;
          return next;
        });
      })
      .catch(() => {
        // Transient failure: allow the next daemon update to retry.
        for (const path of missing) thumbTriedRef.current.delete(path);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daemon.wallpapers]);

  const scopeStatus = useMemo(
    () => wallpaperForTarget(scope, daemon.wallpapers),
    [scope, daemon.wallpapers],
  );

  const activePath = scopeStatus
    ? scopeStatus.id.startsWith("local:")
      ? scopeStatus.id.slice(6)
      : scopeStatus.id
    : null;

  const activeSavedMatch = useMemo(() => {
    if (!activePath) return null;
    if (inspection?.path === activePath && isPlayableKind(inspection.kind)) {
      return savedFromInspection(inspection);
    }
    return (
      settings.recent.find((item) => item.path === activePath) ??
      settings.favorites.find((item) => item.path === activePath) ??
      settings.playlist.find((item) => item.path === activePath) ??
      null
    );
  }, [activePath, inspection, settings.favorites, settings.playlist, settings.recent]);

  // Live Tuning (spec 8.4 / step 3): tuning edits are global settings, so
  // when the inspected wallpaper is the one playing on the current scope,
  // re-apply it to the daemon shortly after the last change. No DB split.
  const liveTuningTimer = useRef<number | null>(null);
  const audioTimer = useRef<number | null>(null);
  // A pending tuning/audio apply must not fire into an unmounted view.
  useEffect(
    () => () => {
      if (liveTuningTimer.current !== null) window.clearTimeout(liveTuningTimer.current);
      if (audioTimer.current !== null) window.clearTimeout(audioTimer.current);
    },
    [],
  );
  const handleUpdateSettings = useCallback(
    (partial: Partial<ManagerSettings>) => {
      const previous = settingsRef.current;
      const next = { ...previous, ...partial };
      useSettingsStore.getState().setSettings(next);
      // Only real changes count: callers may pass the whole settings object.
      const volumeChanged = partial.volume !== undefined && partial.volume !== previous.volume;
      const muteChanged = partial.muted !== undefined && partial.muted !== previous.muted;
      // Mute and volume go straight to the running wallpaper. The one case
      // that needs a reload is unmuting a video or GIF that started with no
      // audio device at all.
      if ((volumeChanged || muteChanged) && daemonRef.current.running) {
        const unmuting = muteChanged && partial.muted === false && previous.muted;
        if (
          unmuting &&
          activeSavedMatch &&
          needsReloadForAudio(activeSavedMatch.kind, activeSavedMatch.path)
        ) {
          if (liveTuningTimer.current !== null) window.clearTimeout(liveTuningTimer.current);
          const item = activeSavedMatch;
          const target = scopeRef.current;
          liveTuningTimer.current = window.setTimeout(() => {
            liveTuningTimer.current = null;
            void applySaved(item, target, next);
          }, 120);
        } else {
          if (audioTimer.current !== null) window.clearTimeout(audioTimer.current);
          audioTimer.current = window.setTimeout(() => {
            audioTimer.current = null;
            void setAudio(
              scopeRef.current,
              muteChanged ? next.muted : null,
              volumeChanged ? next.volume : null,
            ).catch(() => {});
          }, 60);
        }
      }
      const tuningKeys: (keyof ManagerSettings)[] = ["scale", "rate", "audioReactive"];
      const touched = tuningKeys.some(
        (k) => previous[k] !== undefined && partial[k] !== undefined && partial[k] !== previous[k],
      );
      if (!touched) return;
      const insp = inspection;
      if (!insp || !isPlayableKind(insp.kind) || !daemonRef.current.running) return;
      const playingHere = daemonRef.current.wallpapers.some(
        (row) => (row.id.startsWith("local:") ? row.id.slice(6) : row.id) === insp.path && row.state === "playing",
      );
      if (!playingHere) return;
      if (liveTuningTimer.current !== null) window.clearTimeout(liveTuningTimer.current);
      const item = savedFromInspection(insp);
      const target = scopeRef.current;
      liveTuningTimer.current = window.setTimeout(() => {
        liveTuningTimer.current = null;
        void applySaved(item, target, next);
      }, 350);
    },
    [applySaved, activeSavedMatch, inspection],
  );

  const handleVolumeChange = useCallback(
    (volume: number) => {
      handleUpdateSettings({ volume });
    },
    [handleUpdateSettings],
  );

  const handleToggleMute = useCallback(() => {
    handleUpdateSettings({ muted: !settingsRef.current.muted });
  }, [handleUpdateSettings]);

  const handleRestartDaemon = useCallback(async () => {
    if (daemon.running) {
      await daemon.stop();
    }
    const ok = await daemon.reconnect();
    toasts.push(
      ok ? "success" : "error",
      ok ? t(settingsRef.current.language, "app.daemonReady") : t(settingsRef.current.language, "app.daemonStartFailed"),
      ok ? undefined : daemon.error ?? t(settingsRef.current.language, "app.daemonEnsure"),
    );
  }, [daemon, toasts]);

  const handleStopDaemon = useCallback(async () => {
    const ok = await daemon.stop();
    toasts.push(
      ok ? "info" : "error",
      ok ? t(settingsRef.current.language, "app.daemonStoppedToast") : t(settingsRef.current.language, "app.daemonStopFailed"),
      ok ? undefined : daemon.error ?? undefined,
    );
  }, [daemon, toasts]);

  // Global keyboard shortcuts
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key >= "1" && event.key <= "5") {
        event.preventDefault();
        const nextPage = PAGE_SHORTCUTS[Number(event.key) - 1];
        if (nextPage) setPage(nextPage);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void onApplyInspected();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === "ArrowRight") {
        event.preventDefault();
        playNext();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPage("library");
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }

      if (isEditable) return;

      // Plain-key shortcuts stay off while a dialog or the detail drawer is open.
      if (
        useUiStore.getState().shortcutsOpen ||
        useUiStore.getState().detailOpen ||
        useUiStore.getState().mobileNavOpen ||
        !settingsRef.current.onboardingSeen
      ) {
        return;
      }

      if (event.key === "/") {
        event.preventDefault();
        setPage("library");
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(!useUiStore.getState().shortcutsOpen);
        return;
      }

      if (
        event.key === " " &&
        !(target instanceof HTMLButtonElement) &&
        !(target instanceof HTMLAnchorElement) &&
        scopeStatus
      ) {
        event.preventDefault();
        void handlePauseTarget(scope, scopeStatus.state !== "paused");
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlePauseTarget, onApplyInspected, playNext, scope, scopeStatus]);

  const canApply =
    Boolean(inspection) && inspection !== null && isPlayableKind(inspection.kind);

  const inspectedSaved = inspection ? savedFromInspection(inspection) : null;
  const isInspectedFav = Boolean(
    inspection && settings.favorites.some((item) => item.path === inspection.path),
  );
  const isInspectedInPlaylist = Boolean(
    inspection && settings.playlist.some((item) => item.path === inspection.path),
  );
  const isInspectedActiveOnScope = Boolean(
    inspection && activePath && inspection.path === activePath,
  );

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setDetailOpen(false); (lastCardRef.current as HTMLElement | null)?.focus?.(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailOpen]);

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [page]);

  return (
    <div
      className="studio-ambient furis-window flex h-full flex-col text-foreground"
      onPointerMove={(event) => {
        const now = performance.now();
        if (now - pointerAt.current < 50) return;
        pointerAt.current = now;
        const bounds = event.currentTarget.getBoundingClientRect();
        void setPointer(event.clientX - bounds.left, event.clientY - bounds.top).catch(() => {});
      }}
    >
      <TitleBar language={settings.language} />
      <div className="flex min-h-0 min-w-0 flex-1">
      <Sidebar
        page={page}
        onSelectPage={setPage}
        collapsed={settings.sidebarCollapsed}
        onToggleCollapse={() =>
          updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })
        }
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        daemonRunning={daemon.running}
        reconnecting={daemon.reconnecting}
        onReconnect={async () => {
          const ok = await daemon.reconnect();
          toasts.push(
            ok ? "success" : "error",
            ok ? t(settings.language, "app.connectedToast") : t(settings.language, "app.daemonUnreachable"),
            ok ? undefined : daemon.error ?? t(settings.language, "app.daemonEnsure"),
          );
        }}
        displayCount={daemon.monitors.length}
        playlistCount={settings.playlist.length}
        playlistActive={settings.playlistEnabled && settings.playlist.length > 0}
        theme={settings.theme}
        language={settings.language}
        onCycleTheme={cycleTheme}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        telemetry={daemon.telemetry}
        onRestart={() => void handleRestartDaemon()}
        onViewEngineDetails={() => setPage("displays")}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          page={page}
          monitors={daemon.monitors}
          scope={scope}
          onChangeScope={setScope}
          canApply={canApply}
          applyPending={wallpaper.pending}
          onApply={() => void onApplyInspected()}
          onAdd={() => setPage("import")}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onSearchFocus={() => { setPage("library"); window.setTimeout(() => searchInputRef.current?.focus(), 0); }}
          language={settings.language}
        />

        {latestVersion && !updateDismissed ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-tint px-4 py-2 text-[13px] text-foreground lg:px-6">
            <span className="min-w-0">{t(settings.language, "update.available", { version: latestVersion })}</span>
            <button
              type="button"
              disabled={updateInstalling}
              className="inline-flex min-h-8 items-center font-semibold text-primary-ink hover:underline disabled:cursor-wait disabled:opacity-60"
              onClick={() => void handleInstallUpdate()}
            >
              {updateInstalling
                ? t(settings.language, "update.installing")
                : t(settings.language, "update.installNow")}
            </button>
            <button
              type="button"
              className="inline-flex min-h-8 items-center font-medium text-primary-ink hover:underline"
              onClick={() => void openUrl("https://github.com/5456SoDa/Furis-Wallpaper/releases").catch(() => undefined)}
            >
              {t(settings.language, "update.openDownloads")}
            </button>
            <button
              type="button"
              className="ml-auto inline-flex min-h-8 items-center text-muted-foreground hover:text-foreground"
              onClick={() => setUpdateDismissed(true)}
            >
              {t(settings.language, "update.dismiss")}
            </button>
          </div>
        ) : null}

        <main ref={mainRef} className="scroll-stable min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mx-auto w-full max-w-[var(--content-max)] px-4 py-5 lg:px-6 lg:py-6">
          {!daemon.loading && (!daemon.running || daemon.error) ? (
            <div className="mb-5">
              <ErrorBanner
                title={t(settings.language, "app.daemonOfflineTitle")}
                message={
                  daemon.error ??
                  t(settings.language, "app.daemonOfflineMsg")
                }
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={daemon.reconnecting}
                    onClick={() => void daemon.reconnect()}
                  >
                    {daemon.reconnecting ? t(settings.language, "app.connecting") : t(settings.language, "app.reconnectDaemon")}
                  </Button>
                }
              />
            </div>
          ) : null}

          {page === "library" ? (
            <div>
              <LibraryView
                language={settings.language}
                selectedPath={inspection?.path ?? null}
                initialPath={settings.libraryPath}
                ready={hydrated}
                refreshKey={libraryRefresh}
                favorites={settings.favorites}
                activeWallpapers={daemon.wallpapers}
                viewMode={settings.libraryViewMode}
                onChangeViewMode={(libraryViewMode) => updateSettings({ libraryViewMode })}
                onInspect={(next) => { lastCardRef.current = document.activeElement; setInspection(next); setDetailOpen(true); }}
                onApplyEntry={(entry) => {
                  if (!isPlayableKind(entry.kind)) return;
                  void applyOne({ path: entry.path, kind: entry.kind, title: entry.name });
                }}
                onToggleFavorite={(entry) => {
                  const saved: SavedWallpaper = {
                    path: entry.path,
                    kind: entry.kind,
                    title: entry.name,
                  };
                  const cur = useSettingsStore.getState().settings;
                  useSettingsStore.getState().patchSettings({ favorites: toggleSaved(cur.favorites, saved) });
                }}
                onFolderChange={(path) => updateSettings({ libraryPath: path })}
                onStartSlideshow={(items, everySeconds) => {
                  const playlist = items.map((entry) => ({
                    path: entry.path,
                    kind: entry.kind,
                    title: entry.name,
                  }));
                  useSettingsStore.getState().patchSettings({
                    playlist,
                    playlistEnabled: true,
                    playlistSeconds: everySeconds,
                    playlistMinutes: Math.max(1, Math.round(everySeconds / 60)),
                  });
                  const first = playlist[0];
                  if (first) void applySaved(first);
                  toasts.push(
                    "success",
                    t(settings.language, "app.slideshowStarted"),
                    t(settings.language, "app.slideshowHint", { count: playlist.length, secs: everySeconds }),
                  );
                }}
                onAddToPlaylist={(entry) => {
                  const cur = useSettingsStore.getState().settings;
                  if (cur.playlist.some((row) => row.path === entry.path)) return;
                  useSettingsStore.getState().patchSettings({
                    playlist: [...cur.playlist, { path: entry.path, kind: entry.kind, title: entry.name }],
                  });
                  toasts.push("success", t(settings.language, "app.addedPlaylist"), entry.name);
                }}
                applyPending={wallpaper.pending}
                searchInputRef={searchInputRef}
              />

            </div>
          ) : null}

          {detailOpen && inspection ? (
            <div className="fixed inset-x-0 bottom-0 z-40" style={{ top: 44 }}>
              <div aria-hidden="true" className="absolute inset-0 bg-scrim" onClick={() => { setDetailOpen(false); (lastCardRef.current as HTMLElement | null)?.focus?.(); }} />
              <div ref={drawerRef} style={{ width: "min(var(--detail-w), 92vw)" }} className="absolute inset-y-0 right-0">
                <InspectorPanel
                  inspection={inspection}
                  scope={scope}
                  monitors={daemon.monitors}
                  isActiveOnScope={isInspectedActiveOnScope}
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  onApply={() => void onApplyInspected()}
                  applyPending={wallpaper.pending}
                  isFavorite={isInspectedFav}
                  inPlaylist={isInspectedInPlaylist}
                  onClose={() => { setDetailOpen(false); (lastCardRef.current as HTMLElement | null)?.focus?.(); }}
                  onToggleFavorite={(item) => {
                    const cur = useSettingsStore.getState().settings;
                    useSettingsStore.getState().patchSettings({ favorites: toggleSaved(cur.favorites, item) });
                  }}
                  onAddToPlaylist={(item) => {
                    if (settings.playlist.some((row) => row.path === item.path)) return;
                    const cur = useSettingsStore.getState().settings;
                    useSettingsStore.getState().patchSettings({ playlist: [...cur.playlist, item] });
                    toasts.push("success", t(settingsRef.current.language, "app.addedPlaylist"), item.title);
                  }}
                />
              </div>
            </div>
          ) : null}

          {page === "displays" ? (
            <DisplaySelector
              language={settings.language}
              monitors={daemon.monitors}
              wallpapers={daemon.wallpapers}
              selected={scope}
              onSelect={setScope}
              onPauseTarget={(target, paused) => void handlePauseTarget(target, paused)}
              onClearTarget={(target) => void handleClearTarget(target)}
              telemetry={daemon.telemetry}
              cpuHistory={daemon.cpuHistory}
              daemonRunning={daemon.running}
              pending={wallpaper.pending}
              thumbnails={displayThumbs}
            />
          ) : null}

          {page === "playlist" ? (
            <PlaylistPanel
              settings={settings}
              current={inspectedSaved}
              activePath={activePath}
              countdownSeconds={countdownSeconds}
              onChange={(next) => useSettingsStore.getState().setSettings(next)}
              onPlay={(item) => void applySaved(item)}
              onNext={playNext}
              pending={wallpaper.pending}
              onGoToLibrary={() => setPage("library")}
            />
          ) : null}

          {page === "import" ? (
            <ImportLink
              language={settings.language}
              onImported={(next) => {
                setInspection(next);
                toasts.push("success", t(settings.language, "app.importedToast"), next.title);
              }}
              onApplyImported={(next) => {
                setInspection(next);
                void applyOne(savedFromInspection(next));
              }}
            />
          ) : null}

          {page === "settings" ? (
            <SettingsPanel
              settings={settings}
              onChange={(next) => handleUpdateSettings(next)}
              onNotify={(tone, title, detail) => toasts.push(tone, title, detail)}
              daemonRunning={daemon.running}
              daemonBusy={daemon.reconnecting}
              onRestartDaemon={handleRestartDaemon}
              onStopDaemon={handleStopDaemon}
              latestVersion={latestVersion}
              updateInstalling={updateInstalling}
              onInstallUpdate={handleInstallUpdate}
            />
          ) : null}
          </div>
        </main>

        <NowPlayingBar
          scope={scope}
          status={scopeStatus}
          settings={settings}
          pending={wallpaper.pending}
          onPause={() => void handlePauseTarget(scope, true)}
          onResume={() => void handlePauseTarget(scope, false)}
          onClear={() => void handleClearTarget(scope)}
          onNext={playNext}
          onToggleMute={handleToggleMute}
          onVolumeChange={handleVolumeChange}
          monitors={daemon.monitors}
          onResetAllScope={() => setScope({ kind: "all" })}
          playlistCount={settings.playlist.length}
          playlistActive={settings.playlistEnabled && settings.playlist.length > 0}
          countdownSeconds={countdownSeconds}
        />
      </div>

      </div>
      {safeMode ? (
        <div
          role="alert"
          className="fixed inset-x-0 top-12 z-[70] mx-auto flex w-[min(580px,calc(100vw-2rem))] items-center gap-3 rounded-[var(--radius-md)] border border-destructive/40 bg-surface-1 px-4 py-3 text-xs text-foreground shadow-[var(--shadow-overlay)]"
        >
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t(settings.language, "safe.title")}</p>
            <p className="mt-0.5 text-muted-foreground">{t(settings.language, "safe.body")}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const { retrySafeMode } = await import("./api");
                await retrySafeMode();
                setSafeMode(false);
              } catch (err) {
                toasts.push("error", t(settings.language, "safe.retryFailed"), errorText(err));
              }
            }}
            className="h-8 shrink-0 rounded-[var(--radius-sm)] bg-primary px-3 text-xs font-semibold text-primary-foreground"
          >
            {t(settings.language, "safe.retry")}
          </button>
        </div>
      ) : null}
      <DropOverlay language={settings.language} onDropPaths={(paths) => void handleDropPaths(paths)} />
      <ToastStack language={settings.language} toasts={toasts.toasts} onDismiss={toasts.dismiss} />
      <ShortcutsModal language={settings.language} open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <OnboardingModal
        language={settings.language}
        open={!settings.onboardingSeen}
        onClose={() => updateSettings({ onboardingSeen: true })}
        onFolderPicked={(path) => updateSettings({ libraryPath: path })}
      />
    </div>
  );
}

export default App;
