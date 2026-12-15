import type { ManagerSettings } from "../settings";
import { daemonLogDir } from "../api";
import { openPath } from "@tauri-apps/plugin-opener";
import type { MonitorTarget, WallpaperStatus } from "../types";
import { cleanWallpaperName, targetLabel, wallpaperDisplayTitle } from "../types";
import { useEffect, useState } from "react";
import { libraryThumbnails } from "../api";
import {
  IconPause,
  IconPlay,
  IconSkipNext,
  IconStop,
  IconVolume,
} from "./ui/Icons";
import { t } from "../i18n";

interface NowPlayingBarProps {
  scope: MonitorTarget;
  status: WallpaperStatus | undefined;
  settings: ManagerSettings;
  pending: boolean;
  onPause: () => void;
  onResume: () => void;
  onClear: () => void;
  onNext: () => void;
  onToggleMute: () => void;
  onVolumeChange?: (volume: number) => void;
  monitors?: import("../types").MonitorInfo[];
  onResetAllScope: () => void;
  playlistCount: number;
  playlistActive: boolean;
  countdownSeconds: number | null;
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function MiniEqualizer({ playing }: { playing: boolean }) {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  if (!playing || reduced) return null;
  return (
    <span aria-hidden="true" className="mini-eq flex h-3.5 shrink-0 items-end gap-[2px]">
      <span className="mini-eq-bar w-[3px] rounded-full bg-primary" />
      <span className="mini-eq-bar w-[3px] rounded-full bg-primary" />
      <span className="mini-eq-bar w-[3px] rounded-full bg-primary" />
      <span className="mini-eq-bar w-[3px] rounded-full bg-primary" />
    </span>
  );
}

export function NowPlayingBar({
  scope,
  status,
  settings,
  pending,
  onPause,
  onResume,
  onClear,
  onNext,
  onToggleMute,
  onVolumeChange,
  monitors,
  playlistCount,
  playlistActive,
  countdownSeconds,
}: NowPlayingBarProps) {
  const isIdle = !status || !status.id;
  const isPaused = status?.state === "paused";
  const isFailed = status?.state === "failed";
  const isPlaying = status?.state === "playing";
  const activeTitle = status ? wallpaperDisplayTitle(status.id) : t(settings.language, "now.noWallpaper");
  const activePath = status && status.id ? (status.id.startsWith("local:") ? status.id.slice(6) : status.id) : null;
  const displayTitle = activePath ? cleanWallpaperName(activePath) : activeTitle;
  const [nowThumb, setNowThumb] = useState<string | null>(null);
  useEffect(() => {
    setNowThumb(null);
    if (!activePath) return;
    let cancelled = false;
    void libraryThumbnails([activePath])
      .then((rows) => { if (!cancelled && rows[0]?.preview_data_url) setNowThumb(rows[0].preview_data_url); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activePath]);

  const onOpenLogs = async () => {
    try {
      const dir = await daemonLogDir();
      await openPath(dir);
    } catch {
      // The bar already shows the failure; opening the folder is best effort.
    }
  };

  const resolution = (() => {
    if (!monitors || monitors.length === 0) return null;
    const dimsOf = (m: { width_px: number; height_px: number }) => `${m.width_px}×${m.height_px}`;
    if (scope.kind === "connector") {
      const match = monitors.find((m) => m.connector === scope.name);
      return match ? dimsOf(match) : null;
    }
    if (scope.kind === "index") {
      const match = monitors.find((m) => m.index === scope.index);
      return match ? dimsOf(match) : null;
    }
    if (scope.kind === "primary") {
      const match = monitors.find((m) => m.primary);
      return match ? dimsOf(match) : null;
    }
    const unique = Array.from(new Set(monitors.map(dimsOf)));
    return unique.length === 1 ? unique[0]! : null;
  })();

  const metaMono = settings.language === "th" ? "" : "font-mono";

  if (isIdle) {
    return (
      <footer className="sticky bottom-4 z-20 mx-4 mb-4 flex h-10 shrink-0 items-center gap-2 rounded-[var(--radius-lg)] border border-border bg-surface-2 px-4 text-[13px] text-muted-foreground shadow-[var(--shadow-overlay)]">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-faint-foreground" />
        <span className="truncate" title={t(settings.language, "transport.nothingPlaying")}>
          {t(settings.language, "transport.nothingPlaying")}
        </span>
      </footer>
    );
  }

  return (
    <footer className="sticky bottom-4 z-20 mx-4 mb-4 flex h-[60px] shrink-0 items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-surface-2 px-3 shadow-[var(--shadow-overlay)] sm:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <MiniEqualizer playing={isPlaying} />
        {nowThumb ? (
          <img
            src={nowThumb}
            alt=""
            width={44}
            height={28}
            className="h-7 w-11 shrink-0 rounded-[var(--radius-sm)] object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${
              isFailed ? "bg-destructive" : isPaused ? "bg-warning" : "bg-success"
            }`}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="truncate text-sm leading-tight font-semibold text-foreground" title={status?.id}>
            {displayTitle}
          </p>
          <div className="flex min-w-0 items-center gap-1.5 text-xs leading-tight text-muted-foreground">
            <span className={`min-w-0 truncate ${metaMono}`}>
              {t(settings.language, "now.on")} {targetLabel(scope, settings.language, monitors)}
              {resolution ? ` · ${resolution}` : ""}
            </span>
            {isFailed && status?.message ? (
              <>
                <span aria-hidden="true" className="hidden shrink-0 sm:inline">·</span>
                <span
                  className="hidden min-w-0 truncate text-destructive sm:inline"
                  title={status.message}
                >
                  {status.message}
                </span>
                <button
                  type="button"
                  onClick={() => void onOpenLogs()}
                  className="inline-flex min-h-8 shrink-0 items-center text-xs font-medium text-primary-ink hover:underline"
                >
                  {t(settings.language, "now.openLogFolder")}
                </button>
              </>
            ) : null}
          </div>
        </div>
        {playlistActive && countdownSeconds !== null ? (
          <span
            className={`hidden shrink-0 items-center gap-1 rounded-full border border-border bg-surface-3 px-2 py-0.5 text-[11.5px] leading-none text-muted-foreground sm:inline-flex ${
              settings.language === "th" ? "" : "font-mono"
            }`}
          >
            {t(settings.language, "now.nextIn")}
            <span className="font-mono tabular-nums text-foreground">
              {formatClock(countdownSeconds)}
            </span>
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleMute}
          aria-pressed={settings.muted}
          aria-label={
            settings.muted
              ? t(settings.language, "now.unmuteDefault")
              : t(settings.language, "now.muteDefault")
          }
          title={
            settings.muted
              ? t(settings.language, "now.audioMuted")
              : t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })
          }
          className={`flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-transparent transition-colors hover:bg-surface-3 ${
            settings.muted
              ? "text-destructive"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <IconVolume size={17} muted={settings.muted} />
        </button>

        <div
          className="hidden items-center gap-2 min-[1100px]:flex"
          title={t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}
        >
          <input
            type="range"
            aria-label={t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}
            min={0}
            max={100}
            step={1}
            value={Math.round(settings.volume * 100)}
            disabled={settings.muted}
            onChange={(event) => onVolumeChange?.(Number(event.currentTarget.value) / 100)}
            className="w-20 accent-primary disabled:opacity-40"
          />
          <span className="w-9 font-mono text-[11.5px] tabular-nums text-muted-foreground">
            {Math.round(settings.volume * 100)}%
          </span>
        </div>

        {playlistCount > 1 ? (
          <button
            type="button"
            disabled={pending}
            onClick={onNext}
            aria-label={t(settings.language, "now.next")}
            title={t(settings.language, "now.nextTitle")}
            className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface-1 text-foreground transition-colors hover:bg-surface-3 disabled:pointer-events-none disabled:opacity-45"
          >
            <IconSkipNext size={16} />
          </button>
        ) : null}

        {isPaused ? (
          <button
            type="button"
            disabled={pending}
            onClick={onResume}
            aria-label={t(settings.language, "now.resume")}
            title={t(settings.language, "now.resume")}
            className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-transparent bg-primary text-primary-foreground transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-45"
          >
            <IconPlay size={16} />
          </button>
        ) : (
          <button
            type="button"
            disabled={pending || !status}
            onClick={onPause}
            aria-label={t(settings.language, "now.pause")}
            title={t(settings.language, "now.pause")}
            className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-transparent bg-primary text-primary-foreground transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-45"
          >
            <IconPause size={16} />
          </button>
        )}

        <button
          type="button"
          disabled={pending || !status}
          onClick={onClear}
          aria-label={t(settings.language, "now.clear")}
          title={t(settings.language, "now.clear")}
          className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-destructive/35 text-destructive transition-colors hover:bg-destructive-tint disabled:pointer-events-none disabled:opacity-45"
        >
          <IconStop size={16} />
        </button>
      </div>
    </footer>
  );
}
