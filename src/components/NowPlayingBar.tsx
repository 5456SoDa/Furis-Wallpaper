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
import { Badge, Button } from "./ui/Primitives";
import { t, type TranslationKey } from "../i18n";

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
  onResetAllScope,
  playlistCount,
  playlistActive,
  countdownSeconds,
}: NowPlayingBarProps) {
  const isPaused = status?.state === "paused";
  const isFailed = status?.state === "failed";
  const isPlaying = status?.state === "playing";
  const activeTitle = status ? wallpaperDisplayTitle(status.id) : t(settings.language, "now.noWallpaper");
  const activePath = status ? (status.id.startsWith("local:") ? status.id.slice(6) : status.id) : null;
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

  return (
    <footer style={{ height: "var(--nowplaying-h)" }} className="glass-chrome flex shrink-0 items-center justify-between gap-3 px-4 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isFailed ? (
            <Badge tone="danger" dot>{t(settings.language, "now.failed")}</Badge>
          ) : isPaused ? (
            <Badge tone="warning" dot>{t(settings.language, "now.paused")}</Badge>
          ) : isPlaying ? (
            <Badge tone="success" dot>{t(settings.language, "now.playing")}</Badge>
          ) : (
            <Badge tone="neutral">{t(settings.language, "now.idle")}</Badge>
          )}
          <MiniEqualizer playing={isPlaying} />
          <div className="flex min-w-0 items-center gap-2">
            {nowThumb ? (
              <img src={nowThumb} alt="" width={40} height={22} className="h-[22px] w-10 shrink-0 rounded-[4px] object-cover" />
            ) : (
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-success" />
            )}
            <p className="truncate text-sm font-medium text-foreground" title={status?.id}>
              {displayTitle}
            </p>
            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{t(settings.language, "now.on")} {targetLabel(scope, settings.language, monitors)} </span>
            {scope.kind !== "all" && (monitors?.length ?? 0) > 1 ? (
              <button
                type="button"
                onClick={onResetAllScope}
                className="shrink-0 text-xs font-medium text-primary-ink hover:underline"
              >{t(settings.language, "now.switchAll")}</button>
            ) : null}
            {isFailed && status?.message ? (
              <>
                <span aria-hidden="true" className="hidden shrink-0 text-muted-foreground md:inline">·</span>
                <p className="min-w-0 truncate text-xs text-destructive" title={status.message}>{status.message}</p>
                <button
                  type="button"
                  onClick={() => void onOpenLogs()}
                  className="shrink-0 text-xs font-medium text-primary-ink hover:underline"
                >
                  {t(settings.language, "now.openLogFolder")}
                </button>
              </>
            ) : status?.message ? (
              <p className="hidden min-w-0 truncate text-xs text-muted-foreground md:block" title={status.message}>{status.message}</p>
            ) : (
              <p className="hidden truncate tabular-nums text-xs text-muted-foreground sm:block">
                {t(settings.language, "now.scale")} {t(settings.language, `scale.${settings.scale}` as TranslationKey)} · {t(settings.language, "now.rate")} {settings.rate.toFixed(1)}x ·{" "}                {settings.muted ? t(settings.language, "now.muted") : t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}
                {playlistActive && countdownSeconds !== null
                  ? ` · ${t(settings.language, "now.nextIn")} ${formatClock(countdownSeconds)}`
                  : ""}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden items-center gap-1.5 sm:flex" title={t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={settings.muted ? t(settings.language, "now.unmuteDefault") : t(settings.language, "now.muteDefault")}
            title={settings.muted ? t(settings.language, "now.audioMuted") : t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}
            className={`flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors hover:bg-surface-2 ${settings.muted ? "text-destructive" : "text-muted-foreground hover:text-foreground"}`}
          >
            <IconVolume size={15} muted={settings.muted} />
          </button>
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
          <span className="w-9 tabular-nums text-xs text-muted-foreground">{Math.round(settings.volume * 100)}%</span>
        </div>
        {playlistCount > 1 ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onNext}
            title={t(settings.language, "now.nextTitle")}
          >
            <IconSkipNext size={14} />
            <span>{t(settings.language, "now.next")}</span>
          </Button>
        ) : null}

        {isPaused ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onResume}
          >
            <IconPlay size={14} />
            <span>{t(settings.language, "now.resume")}</span>
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending || !status}
            onClick={onPause}
          >
            <IconPause size={14} />
            <span>{t(settings.language, "now.pause")}</span>
          </Button>
        )}

        <Button
          variant="destructive"
          size="sm"
          disabled={pending || !status}
          onClick={onClear}
        >
          <IconStop size={14} />
          <span>{t(settings.language, "now.clear")}</span>
        </Button>
      </div>
    </footer>
  );
}
