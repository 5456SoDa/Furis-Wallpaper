import { create } from "zustand";
import type { MonitorInfo, MonitorTarget, TelemetryReport, WallpaperStatus } from "../types";
import type { PageId } from "../types";
import {
  defaultSettings,
  sanitizeSettings,
  type ManagerSettings,
} from "../settings";

/**
 * Furis manager stores (Zustand).
 *
 * One store per concern so each screen subscribes only to what it draws:
 *  - ui:      current page, scope (target monitor), detail drawer open
 *  - daemon:  engine connection, monitors, statuses, telemetry
 *  - settings: playback/appearance settings + favorites/recent/playlist
 *  - toasts:  notification stack
 *
 * Settings are persisted to SQLite (see App.tsx sync effect); localStorage
 * is read once at first launch and imported, then never written again.
 */

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
}

/* ---------------- UI store ---------------- */

interface UiState {
  page: PageId;
  setPage: (page: PageId) => void;
  scope: MonitorTarget;
  setScope: (scope: MonitorTarget) => void;
  detailOpen: boolean;
  setDetailOpen: (open: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  page: "library",
  setPage: (page) => set({ page }),
  scope: { kind: "all" },
  setScope: (scope) => set({ scope }),
  detailOpen: false,
  setDetailOpen: (detailOpen) => set({ detailOpen }),
  mobileNavOpen: false,
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  shortcutsOpen: false,
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
}));

/* ---------------- Daemon store ---------------- */

interface DaemonState {
  monitors: MonitorInfo[];
  wallpapers: WallpaperStatus[];
  telemetry: TelemetryReport | null;
  cpuHistory: number[];
  ramHistory: number[];
  running: boolean;
  loading: boolean;
  reconnecting: boolean;
  error: string | null;
  setDaemon: (patch: Partial<DaemonState>) => void;
}

export const useDaemonStore = create<DaemonState>((set) => ({
  monitors: [],
  wallpapers: [],
  telemetry: null,
  cpuHistory: [],
  ramHistory: [],
  running: false,
  loading: true,
  reconnecting: false,
  error: null,
  setDaemon: (patch) => set(patch),
}));

/* ---------------- Settings store ---------------- */

interface SettingsState {
  settings: ManagerSettings;
  hydrated: boolean;
  setSettings: (next: ManagerSettings) => void;
  patchSettings: (partial: Partial<ManagerSettings>) => void;
  setHydrated: (hydrated: boolean) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: defaultSettings,
  hydrated: false,
  setSettings: (settings) => set({ settings: sanitizeSettings(settings) }),
  patchSettings: (partial) =>
    set((state) => ({ settings: { ...state.settings, ...partial } })),
  setHydrated: (hydrated) => set({ hydrated }),
}));

/* ---------------- Toast store ---------------- */

interface ToastState {
  toasts: ToastItem[];
  push: (tone: ToastTone, title: string, detail?: string) => number;
  dismiss: (id: number) => void;
}

let nextToastId = 1;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (tone, title, detail) => {
    const id = nextToastId++;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, tone, title, detail }] }));
    if (tone !== "error") {
      window.setTimeout(() => get().dismiss(id), 3800);
    }
    return id;
  },
  dismiss: (id) =>
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) })),
}));

/** Convenience push for use outside React components. */
export function pushToast(tone: ToastTone, title: string, detail?: string): void {
  useToastStore.getState().push(tone, title, detail);
}
