import { useState } from "react";
import type { ManagerSettings, SavedWallpaper } from "../settings";
import { kindLabel, wallpaperDisplayTitle } from "../types";
import { libraryThumbnails } from "../api";
import { useEffect } from "react";
import {
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconGrip,
  IconKind,
  IconPlay,
  IconPlaylist,
  IconPlus,
  IconShuffle,
  IconSkipNext,
  IconTrash,
} from "./ui/Icons";
import { Badge, Button, EmptyState, Switch } from "./ui/Primitives";
import { t } from "../i18n";

interface PlaylistPanelProps {
  settings: ManagerSettings;
  current: SavedWallpaper | null;
  activePath: string | null;
  countdownSeconds: number | null;
  onChange: (next: ManagerSettings) => void;
  onPlay: (item: SavedWallpaper) => void;
  onNext: () => void;
  pending: boolean;
  onGoToLibrary?: () => void;
}

const INTERVAL_PRESETS = [
  { label: "30s", seconds: 30 },
  { label: "1m", seconds: 60 },
  { label: "5m", seconds: 300 },
  { label: "15m", seconds: 900 },
  { label: "30m", seconds: 1800 },
];

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PlaylistPanel({
  settings,
  current,
  activePath,
  countdownSeconds,
  onChange,
  onPlay,
  onNext,
  pending,
  onGoToLibrary,
}: PlaylistPanelProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const isCustomInterval = !INTERVAL_PRESETS.some((p) => p.seconds === settings.playlistSeconds);
  useEffect(() => {
    const paths = settings.playlist.map((i) => i.path).filter((p) => !thumbs[p]);
    if (!paths.length) return;
    let cancelled = false;
    void libraryThumbnails(paths.slice(0, 48))
      .then((rows) => {
        if (cancelled) return;
        setThumbs((prev) => {
          const next = { ...prev };
          for (const r of rows) if (r.preview_data_url) next[r.path] = r.preview_data_url;
          return next;
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.playlist]);
  function patch(partial: Partial<ManagerSettings>) {
    onChange({ ...settings, ...partial });
  }

  function enqueue(item: SavedWallpaper) {
    if (item.kind === "directory") return;
    if (settings.playlist.some((entry) => entry.path === item.path)) return;
    patch({ playlist: [...settings.playlist, item] });
  }

  function removeAt(index: number) {
    patch({ playlist: settings.playlist.filter((_, idx) => idx !== index) });
  }

  function move(index: number, direction: -1 | 1) {
    const next = settings.playlist.slice();
    const target = index + direction;
    const item = next[index];
    const swap = next[target];
    if (!item || !swap) return;
    next[index] = swap;
    next[target] = item;
    patch({ playlist: next });
  }

  const playlistPaths = new Set(settings.playlist.map((item) => item.path));
  const canAddCurrent =
    Boolean(current) &&
    current?.kind !== "directory" &&
    !playlistPaths.has(current?.path ?? "");

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      {/* Scheduler controls */}
      <section className="glass-panel rounded-[var(--radius-lg)] border p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">{t(settings.language, "playlist.schedule")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "playlist.scheduleHint")}
            </p>
          </div>
          {settings.playlistEnabled && countdownSeconds !== null ? (
            <Badge tone="success" dot>
              <span className="tabular-nums">{t(settings.language, "playlist.nextIn")} {formatCountdown(countdownSeconds)}</span>
            </Badge>
          ) : (
            <Badge tone="neutral">{t(settings.language, "playlist.manual")}</Badge>
          )}
        </div>

        <div className="mt-4 divide-y divide-border">
          <Switch
            label={t(settings.language, "playlist.rotate")}
            description={t(settings.language, "playlist.rotateHint")}
            checked={settings.playlistEnabled}
            onChange={(playlistEnabled) => patch({ playlistEnabled })}
          />
          <Switch
            label={t(settings.language, "playlist.shuffle")}
            description={t(settings.language, "playlist.shuffleHint")}
            checked={settings.shufflePlaylist}
            onChange={(shufflePlaylist) => patch({ shufflePlaylist })}
          />
        </div>

        <div className="mt-4 border-t border-border pt-4">
          <span className="block text-xs font-medium text-muted-foreground">
            {t(settings.language, "playlist.interval")}
          </span>
          <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t(settings.language, "playlist.interval")}>
            {INTERVAL_PRESETS.map((preset) => {
              const active = !isCustomInterval && settings.playlistSeconds === preset.seconds;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    patch({
                      playlistSeconds: preset.seconds,
                      playlistMinutes: Math.max(1, Math.round(preset.seconds / 60)),
                    })
                  }
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={isCustomInterval}
              onClick={() => {
                if (!isCustomInterval) patch({ playlistSeconds: 45, playlistMinutes: 1 });
              }}
              className={`h-8 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors ${
                isCustomInterval
                  ? "border-primary bg-primary-tint text-primary-ink"
                  : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
              }`}
            >
              {t(settings.language, "playlist.custom")}
            </button>
            {isCustomInterval ? (
              <span className="inline-flex items-center gap-1.5">
                <input
                  id="playlist-seconds"
                  aria-label={t(settings.language, "playlist.seconds")}
                  inputMode="numeric"
                  min={5}
                  value={settings.playlistSeconds}
                  onChange={(event) => {
                    const parsed = Number(event.currentTarget.value);
                    const seconds = Number.isFinite(parsed) && parsed >= 5 ? Math.floor(parsed) : 5;
                    patch({
                      playlistSeconds: seconds,
                      playlistMinutes: Math.max(1, Math.round(seconds / 60)),
                    });
                  }}
                  className="h-8 w-20 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 tabular-nums font-mono text-xs text-foreground"
                />
                <span className="text-xs text-muted-foreground">{t(settings.language, "playlist.seconds")}</span>
              </span>
            ) : null}
          </div>
        </div>
      </section>

      {/* Queue section */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">{t(settings.language, "playlist.queue")}{" "}
            <span className="tabular-nums text-muted-foreground">({settings.playlist.length})</span>
          </h2>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={!canAddCurrent}
              onClick={() => current && enqueue(current)}
            >
              <IconPlus size={14} />
              <span>{t(settings.language, "playlist.addSelected")}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={pending || settings.playlist.length < 2}
              className="disabled:cursor-not-allowed disabled:opacity-40"
              onClick={onNext}
            >
              {settings.shufflePlaylist ? <IconShuffle size={14} /> : <IconSkipNext size={14} />}
              <span>{t(settings.language, "playlist.next")}</span>
            </Button>
            {settings.playlist.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => patch({ playlist: [], playlistEnabled: false })}
              >{t(settings.language, "playlist.clearQueue")}</Button>
            ) : null}
          </div>
        </div>

        {settings.playlist.length === 0 ? (
          <EmptyState
            icon={<IconPlaylist size={20} />}
            title={t(settings.language, "playlist.emptyTitle")}
            description={t(settings.language, "playlist.emptyHint")}
            action={
              onGoToLibrary ? (
                <Button variant="primary" size="sm" onClick={onGoToLibrary}>
                  <IconPlus size={14} />
                  <span>{t(settings.language, "playlist.addFromLibrary")}</span>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ol className="glass-panel divide-y divide-border overflow-hidden rounded-[var(--radius-lg)] border">
            {settings.playlist.map((item, index) => {
              const isPlaying = activePath === item.path;
              return (
                <li
                  key={item.path}
                  draggable
                  onDragStart={(e) => { setDragIndex(index); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex === null || dragIndex === index) { setDragIndex(null); return; }
                    const next = settings.playlist.slice();
                    const [moved] = next.splice(dragIndex, 1);
                    next.splice(index, 0, moved!);
                    patch({ playlist: next });
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={`flex items-center gap-3 px-4 py-3 transition-colors ${
                    isPlaying ? "bg-primary-tint/50" : "hover:bg-surface-2/40"
                  } ${dragIndex === index ? "opacity-50" : ""}`}
                >
                  <span className="cursor-grab text-muted-foreground active:cursor-grabbing" aria-hidden="true" title={t(settings.language, "playlist.dragHint")}>
                    <IconGrip size={16} />
                  </span>
                  <span className="w-6 shrink-0 tabular-nums font-mono text-xs text-muted-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {thumbs[item.path] ? (
                    <img src={thumbs[item.path]} alt="" width={64} height={36} className="h-9 w-16 shrink-0 rounded-[4px] object-cover" />
                  ) : (
                    <div className="flex h-9 w-16 shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface-2/80 text-muted-foreground">
                      <IconKind kind={item.kind} size={15} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-foreground">{wallpaperDisplayTitle(item.title)}</p>
                      <Badge tone="neutral">{kindLabel(item.kind, settings.language)}</Badge>
                      {isPlaying ? (
                        <Badge tone="success" dot>{t(settings.language, "playlist.active")}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {item.path}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pending}
                      onClick={() => onPlay(item)}
                      aria-label={`Play ${item.title}`}
                    >
                      <IconPlay size={13} />
                      <span className="hidden sm:inline">{t(settings.language, "playlist.play")}</span>
                    </Button>
                    <button
                      type="button"
                      aria-label={`Move ${item.title} up`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                      className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground disabled:opacity-35"
                    >
                      <IconChevronUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${item.title} down`}
                      disabled={index === settings.playlist.length - 1}
                      onClick={() => move(index, 1)}
                      className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground disabled:opacity-35"
                    >
                      <IconChevronDown size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.title} from queue`}
                      onClick={() => removeAt(index)}
                      className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-destructive-tint hover:text-destructive"
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Quick-enqueue from Favorites */}
      {settings.favorites.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">{t(settings.language, "playlist.favorites")}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {settings.favorites.map((item) => {
              const queued = playlistPaths.has(item.path);
              return (
                <div
                  key={item.path}
                  className="glass-panel flex items-center gap-2.5 rounded-[var(--radius-md)] border px-3.5 py-2.5"
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-2/80 text-muted-foreground">
                    <IconKind kind={item.kind} size={15} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{kindLabel(item.kind, settings.language)}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={queued}
                    aria-label={queued ? `${item.title} in queue` : `Add ${item.title} to queue`}
                    onClick={() => enqueue(item)}
                  >
                    {queued ? <IconCheck size={13} /> : <IconPlus size={13} />}
                    <span>{queued ? t(settings.language, "playlist.queued") : t(settings.language, "playlist.queueAdd")}</span>
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Recent history */}
      {settings.recent.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">{t(settings.language, "playlist.recent")}</h2>
            <Button variant="ghost" size="sm" onClick={() => patch({ recent: [] })}>{t(settings.language, "playlist.clearHistory")}</Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {settings.recent.map((item) => {
              const queued = playlistPaths.has(item.path);
              return (
                <div
                  key={item.path}
                  className="glass-panel flex items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2"
                >
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onPlay(item)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-sm)] py-0.5 text-left transition-colors hover:text-primary-ink disabled:opacity-50"
                  >
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-2/80 text-muted-foreground">
                      <IconKind kind={item.kind} size={15} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{kindLabel(item.kind, settings.language)}</p>
                    </div>
                  </button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={queued}
                    aria-label={queued ? `${item.title} in queue` : `Queue ${item.title}`}
                    onClick={() => enqueue(item)}
                  >
                    {queued ? <IconCheck size={13} /> : <IconPlus size={13} />}
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
