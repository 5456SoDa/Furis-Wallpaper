import { useEffect, useState } from "react";
import type { ManagerSettings, SavedWallpaper } from "../settings";
import { kindLabel, wallpaperDisplayTitle } from "../types";
import { libraryThumbnails } from "../api";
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
  IconStar,
  IconTrash,
} from "./ui/Icons";
import {
  Badge,
  Button,
  EmptyState,
  Field,
  IconButton,
  SegmentedControl,
  Switch,
  type SegmentedOption,
} from "./ui/Primitives";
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

const CUSTOM_INTERVAL = "custom";

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Seconds input that keeps a draft while typing and clamps on leave. */
function SecondsField({
  value,
  language,
  onCommit,
}: {
  value: number;
  language: ManagerSettings["language"];
  onCommit: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    const seconds = Number.isFinite(parsed) && parsed >= 5 ? Math.min(parsed, 86_400) : value;
    if (seconds !== value) onCommit(seconds);
    setDraft(String(seconds));
  };
  return (
    <div className="mt-2 w-24">
      <Field id="playlist-seconds" label={t(language, "playlist.seconds")}>
        <input
          id="playlist-seconds"
          aria-label={t(language, "playlist.seconds")}
          inputMode="numeric"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value.replace(/[^\d]/g, ""))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className="h-8 w-full rounded-[var(--radius-sm)] border border-border bg-input px-2.5 font-mono text-xs tabular-nums text-foreground"
        />
      </Field>
    </div>
  );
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
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const language = settings.language;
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

  function applyInterval(value: string) {
    if (value === CUSTOM_INTERVAL) {
      if (!isCustomInterval) patch({ playlistSeconds: 45, playlistMinutes: 1 });
      return;
    }
    const preset = INTERVAL_PRESETS.find((p) => p.label === value);
    if (!preset) return;
    patch({
      playlistSeconds: preset.seconds,
      playlistMinutes: Math.max(1, Math.round(preset.seconds / 60)),
    });
  }

  const playlistPaths = new Set(settings.playlist.map((item) => item.path));
  const canAddCurrent =
    Boolean(current) &&
    current?.kind !== "directory" &&
    !playlistPaths.has(current?.path ?? "");
  const addableFavorites = settings.favorites.filter(
    (item) => item.kind !== "directory" && !playlistPaths.has(item.path),
  );
  const intervalOptions: SegmentedOption<string>[] = [
    ...INTERVAL_PRESETS.map((preset) => ({ value: preset.label, label: preset.label })),
    { value: CUSTOM_INTERVAL, label: t(language, "playlist.custom") },
  ];
  const intervalValue = isCustomInterval
    ? CUSTOM_INTERVAL
    : (INTERVAL_PRESETS.find((p) => p.seconds === settings.playlistSeconds)?.label ?? CUSTOM_INTERVAL);

  return (
    <div className="mx-auto w-full max-w-5xl pb-8">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
        {/* Queue */}
        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-foreground">
              {t(language, "playlist.queue")}{" "}
              <span className="font-mono text-xs font-normal tabular-nums text-muted-foreground">
                ({settings.playlist.length})
              </span>
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={!canAddCurrent}
                onClick={() => current && enqueue(current)}
              >
                <IconPlus size={14} />
                <span>{t(language, "playlist.addSelected")}</span>
              </Button>
              {settings.playlist.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => patch({ playlist: [], playlistEnabled: false })}
                >
                  <IconTrash size={14} />
                  <span>{t(language, "playlist.clearQueue")}</span>
                </Button>
              ) : null}
            </div>
          </div>

          {settings.playlist.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-border bg-surface-1">
              <EmptyState
                icon={<IconPlaylist size={20} />}
                title={t(language, "playlist.emptyTitle")}
                description={t(language, "playlist.emptyHint")}
                action={
                  <>
                    {onGoToLibrary ? (
                      <Button variant="primary" size="sm" onClick={onGoToLibrary}>
                        <IconPlus size={14} />
                        <span>{t(language, "playlist.addFromLibrary")}</span>
                      </Button>
                    ) : null}
                    {addableFavorites.length > 0 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          patch({ playlist: [...settings.playlist, ...addableFavorites] })
                        }
                      >
                        <IconStar size={14} />
                        <span>{t(language, "playlist.addFavorites")}</span>
                      </Button>
                    ) : null}
                  </>
                }
              />
            </div>
          ) : (
            <ol className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-1">
              {settings.playlist.map((item, index) => {
                const isPlaying = activePath === item.path;
                const displayTitle = wallpaperDisplayTitle(item.title);
                const isDragTarget = dragIndex !== null && dragIndex !== index && dragOverIndex === index;
                return (
                  <li
                    key={item.path}
                    draggable
                    onDragStart={(e) => {
                      setDragIndex(index);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragIndex !== null && dragIndex !== index) setDragOverIndex(index);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex === null || dragIndex === index) {
                        setDragIndex(null);
                        setDragOverIndex(null);
                        return;
                      }
                      const next = settings.playlist.slice();
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(index, 0, moved!);
                      patch({ playlist: next });
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={`relative flex items-center gap-2.5 border-b border-border px-3 py-2 transition-colors last:border-b-0 ${
                      isPlaying ? "bg-surface-3" : "hover:bg-surface-2/60"
                    } ${dragIndex === index ? "opacity-50" : ""} ${
                      isDragTarget ? "bg-primary-tint ring-1 ring-inset ring-primary/40" : ""
                    }`}
                  >
                    {isPlaying ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-[3px] bg-primary"
                      />
                    ) : null}
                    <span
                      className="shrink-0 cursor-grab text-faint-foreground active:cursor-grabbing"
                      aria-hidden="true"
                      title={t(language, "playlist.dragHint")}
                    >
                      <IconGrip size={16} />
                    </span>
                    <span className="w-5 shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {thumbs[item.path] ? (
                      <img
                        src={thumbs[item.path]}
                        alt=""
                        width={56}
                        height={36}
                        className="h-9 w-14 shrink-0 rounded-[var(--radius-sm)] border border-border object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-14 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-2 text-muted-foreground">
                        <IconKind kind={item.kind} size={15} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p
                          className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
                          title={displayTitle}
                        >
                          {displayTitle}
                        </p>
                        {isPlaying ? (
                          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-success/30 bg-surface-1 px-2 py-0.5 text-[11.5px] font-medium leading-[1.3] text-success">
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 rounded-full bg-current"
                            />
                            {t(language, "playlist.active")}
                          </span>
                        ) : null}
                        {isPlaying && countdownSeconds !== null ? (
                          <span className="inline-flex shrink-0 rounded-full bg-surface-1 p-0.5">
                            <Badge
                              tone={settings.playlistEnabled ? "accent" : "neutral"}
                              className="font-mono tabular-nums"
                            >
                              {formatCountdown(countdownSeconds)}
                            </Badge>
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground" title={item.path}>
                        {kindLabel(item.kind, language)}
                        <span className="text-faint-foreground"> · </span>
                        <span className="font-mono text-[11.5px]">{item.path}</span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <IconButton
                        size="sm"
                        disabled={pending}
                        label={`${t(language, "playlist.play")} ${displayTitle}`}
                        onClick={() => onPlay(item)}
                      >
                        <IconPlay size={13} />
                      </IconButton>
                      <IconButton
                        size="sm"
                        label={t(language, "playlist.moveUp", { title: item.title })}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <IconChevronUp size={15} />
                      </IconButton>
                      <IconButton
                        size="sm"
                        label={t(language, "playlist.moveDown", { title: item.title })}
                        disabled={index === settings.playlist.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <IconChevronDown size={15} />
                      </IconButton>
                      <button
                        type="button"
                        aria-label={t(language, "playlist.removeItem", { title: item.title })}
                        title={t(language, "playlist.removeItem", { title: item.title })}
                        onClick={() => removeAt(index)}
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-destructive-tint hover:text-destructive"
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

        {/* Rotation column */}
        <aside className="flex min-w-0 flex-col gap-4">
          <section className="rounded-[var(--radius-lg)] border border-border bg-surface-1 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-foreground">
                {t(language, "playlist.rotation")}
              </h2>
              {settings.playlistEnabled && countdownSeconds !== null ? (
                <Badge tone="accent" dot>
                  <span>{t(language, "playlist.nextIn")}</span>
                  <span className="font-mono tabular-nums">{formatCountdown(countdownSeconds)}</span>
                </Badge>
              ) : (
                <Badge tone="neutral">{t(language, "playlist.manual")}</Badge>
              )}
            </div>

            <div className="mt-3 space-y-2">
              <Switch
                label={t(language, "playlist.rotate")}
                description={t(language, "playlist.rotateHint")}
                checked={settings.playlistEnabled}
                onChange={(playlistEnabled) => patch({ playlistEnabled })}
              />
              <Switch
                label={t(language, "playlist.shuffle")}
                description={t(language, "playlist.shuffleHint")}
                checked={settings.shufflePlaylist}
                onChange={(shufflePlaylist) => patch({ shufflePlaylist })}
              />
            </div>

            <div className="mt-3 border-t border-border pt-3">
              <span className="block text-xs font-medium text-muted-foreground">
                {t(language, "playlist.interval")}
              </span>
              <div className="mt-2">
                <SegmentedControl
                  options={intervalOptions}
                  value={intervalValue}
                  onChange={applyInterval}
                  ariaLabel={t(language, "playlist.interval")}
                />
              </div>
              {isCustomInterval ? (
                <SecondsField
                  value={settings.playlistSeconds}
                  language={language}
                  onCommit={(seconds) =>
                    patch({
                      playlistSeconds: seconds,
                      playlistMinutes: Math.max(1, Math.round(seconds / 60)),
                    })
                  }
                />
              ) : null}
            </div>

            <Button
              variant="primary"
              size="md"
              className="mt-4 w-full"
              disabled={pending || settings.playlist.length < 2}
              onClick={onNext}
            >
              {settings.shufflePlaylist ? <IconShuffle size={15} /> : <IconSkipNext size={15} />}
              <span>{t(language, "playlist.next")}</span>
            </Button>
          </section>

          {settings.favorites.length > 0 ? (
            <section className="rounded-[var(--radius-lg)] border border-border bg-surface-1 p-4">
              <h3 className="text-[13px] font-semibold text-foreground">
                {t(language, "playlist.favorites")}
              </h3>
              <ul className="mt-2 divide-y divide-border">
                {settings.favorites.map((item) => {
                  const queued = playlistPaths.has(item.path);
                  return (
                    <li key={item.path} className="flex items-center gap-2.5 py-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-2 text-muted-foreground">
                        <IconKind kind={item.kind} size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-[13px] font-medium text-foreground"
                          title={item.title}
                        >
                          {item.title}
                        </p>
                        <p className="truncate text-[11.5px] text-muted-foreground">
                          {kindLabel(item.kind, language)}
                        </p>
                      </div>
                      <IconButton
                        size="sm"
                        disabled={queued}
                        label={
                          queued
                            ? t(language, "playlist.inQueue", { title: item.title })
                            : t(language, "playlist.addToQueue", { title: item.title })
                        }
                        onClick={() => enqueue(item)}
                      >
                        {queued ? <IconCheck size={14} /> : <IconPlus size={14} />}
                      </IconButton>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {settings.recent.length > 0 ? (
            <section className="rounded-[var(--radius-lg)] border border-border bg-surface-1 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-foreground">
                  {t(language, "playlist.recent")}
                </h3>
                <Button variant="ghost" size="sm" onClick={() => patch({ recent: [] })}>
                  {t(language, "playlist.clearHistory")}
                </Button>
              </div>
              <ul className="mt-2 divide-y divide-border">
                {settings.recent.slice(0, 8).map((item) => {
                  const queued = playlistPaths.has(item.path);
                  return (
                    <li key={item.path} className="flex items-center gap-1 py-1.5">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => onPlay(item)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-sm)] px-1 py-1 text-left transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-surface-2 disabled:opacity-50"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-2 text-muted-foreground">
                          <IconKind kind={item.kind} size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-[13px] font-medium text-foreground"
                            title={item.title}
                          >
                            {item.title}
                          </span>
                          <span className="block truncate text-[11.5px] text-muted-foreground">
                            {kindLabel(item.kind, language)}
                          </span>
                        </span>
                      </button>
                      <IconButton
                        size="sm"
                        disabled={queued}
                        label={
                          queued
                            ? t(language, "playlist.inQueue", { title: item.title })
                            : t(language, "playlist.addToQueue", { title: item.title })
                        }
                        onClick={() => enqueue(item)}
                      >
                        {queued ? <IconCheck size={14} /> : <IconPlus size={14} />}
                      </IconButton>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
