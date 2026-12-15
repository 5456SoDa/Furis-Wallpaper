import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { allowMediaPath } from "../api";
import { useEffect, useState } from "react";
import type { ManagerSettings, SavedWallpaper } from "../settings";
import { t, type TranslationKey } from "../i18n";
import type { Inspection, MonitorInfo, MonitorTarget, ScaleMode } from "../types";
import { isPlayableKind, kindLabel, targetLabel } from "../types";
import { parentDir } from "../workshop";
import {
  IconCheck,
  IconClose,
  IconCopy,
  IconFolder,
  IconKind,
  IconPlay,
  IconPlus,
  IconSliders,
  IconStar,
} from "./ui/Icons";
import { Button, IconButton, SegmentedControl, Slider, Switch } from "./ui/Primitives";

interface InspectorPanelProps {
  inspection: Inspection | null;
  scope: MonitorTarget;
  monitors?: MonitorInfo[];
  isActiveOnScope: boolean;
  settings: ManagerSettings;
  onUpdateSettings: (patch: Partial<ManagerSettings>) => void;
  onApply: () => void;
  applyPending: boolean;
  isFavorite: boolean;
  inPlaylist: boolean;
  onToggleFavorite: (item: SavedWallpaper) => void;
  onAddToPlaylist: (item: SavedWallpaper) => void;
  onClose?: () => void;
}

const scaleOptions: { value: ScaleMode; labelKey: TranslationKey }[] = [
  { value: "fill", labelKey: "scale.fill" },
  { value: "fit", labelKey: "scale.fit" },
  { value: "stretch", labelKey: "scale.stretch" },
  { value: "center", labelKey: "scale.center" },
];

function fileFormat(path: string): string {
  const match = path.match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1]!.toUpperCase() : "—";
}

function pathBaseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : trimmed;
}

export function InspectorPanel({
  inspection,
  scope,
  monitors,
  isActiveOnScope,
  settings,
  onUpdateSettings,
  onApply,
  applyPending,
  isFavorite,
  inPlaylist,
  onToggleFavorite,
  onAddToPlaylist,
  onClose,
}: InspectorPanelProps) {
  const [copied, setCopied] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    setMediaFailed(false);
  }, [inspection?.path]);

  useEffect(() => {
    if (!inspection) return;
    if (inspection.kind === "video" || (inspection.kind === "image" && !inspection.preview_data_url)) {
      allowMediaPath(inspection.path).catch(() => {});
    }
  }, [inspection?.path, inspection?.kind, inspection?.preview_data_url]);

  if (!inspection) return null;

  const playable = isPlayableKind(inspection.kind);
  const savedItem: SavedWallpaper = {
    path: inspection.path,
    kind: inspection.kind,
    title: inspection.title || inspection.path,
  };

  let assetUrl: string | null = null;
  if (!mediaFailed && (inspection.kind === "video" || (inspection.kind === "image" && !inspection.preview_data_url))) {
    try {
      assetUrl = convertFileSrc(inspection.path);
    } catch {
      assetUrl = null;
    }
  }

  const folderPath = parentDir(inspection.path);
  const folderName = folderPath === "/" ? "/" : pathBaseName(folderPath) || "—";
  const format = fileFormat(inspection.path);
  const kindText = kindLabel(inspection.kind, settings.language);
  const isThai = settings.language === "th";

  function copyPath() {
    if (!inspection) return;
    void navigator.clipboard
      ?.writeText(inspection.path)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  }

  async function revealInFolder() {
    if (!inspection) return;
    const dir = parentDir(inspection.path);
    if (!dir) return;
    try {
      await openPath(dir);
    } catch {
      // Best effort: the OS opener may be unavailable.
    }
  }

  return (
    <aside
      aria-label={t(settings.language, "insp.aria2")}
      className="drawer-in flex h-full w-full flex-col overflow-hidden border-l border-border bg-surface-1 shadow-[var(--shadow-overlay)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-2">
        <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <IconKind kind={inspection.kind} size={16} />
          <span className="truncate">{kindText}</span>
        </p>
        {onClose ? (
          <IconButton label={t(settings.language, "insp.close")} size="sm" onClick={onClose}>
            <IconClose size={16} />
          </IconButton>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pt-2 pb-5">
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[var(--radius-md)] bg-surface-2">
          {inspection.preview_data_url ? (
            <img
              src={inspection.preview_data_url}
              alt={inspection.title}
              className="h-full w-full object-cover"
            />
          ) : inspection.kind === "video" && assetUrl && !mediaFailed ? (
            <video
              key={assetUrl}
              src={assetUrl}
              muted
              loop
              autoPlay
              playsInline
              onError={() => setMediaFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : inspection.kind === "image" && assetUrl && !mediaFailed ? (
            <img
              src={assetUrl}
              alt={inspection.title}
              onError={() => setMediaFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <IconKind kind={inspection.kind} size={28} />
              <span className="px-4 text-center text-xs font-medium">
                {t(settings.language, "insp.previewUnavailable", { kind: kindText })}
              </span>
            </div>
          )}

          {isActiveOnScope ? (
            <span className="absolute top-2.5 left-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full bg-black/55 px-2 py-0.5 text-xs font-medium text-white">
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
              <span className="truncate">
                {t(settings.language, "insp.activeOn", { target: targetLabel(scope, settings.language, monitors) })}
              </span>
            </span>
          ) : null}
        </div>

        <div className="min-w-0">
          <h2
            title={inspection.title}
            className={`truncate font-display text-[length:var(--text-title)] font-semibold leading-[var(--lh-title)] text-foreground ${
              isThai ? "" : "tracking-[var(--tracking-title)]"
            }`}
          >
            {inspection.title}
          </h2>
          {inspection.description ? (
            <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {inspection.description}
            </p>
          ) : null}
        </div>

        <section aria-label={t(settings.language, "insp.meta")} className="space-y-2.5">
          <h3 className="text-[length:var(--text-label)] font-medium text-muted-foreground">
            {t(settings.language, "insp.meta")}
          </h3>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
            <dt className="text-[length:var(--text-label)] text-muted-foreground">
              {t(settings.language, "lib.typeCol")}
            </dt>
            <dd className="min-w-0 truncate text-[12.5px] text-foreground" title={kindText}>
              {kindText}
            </dd>
            <dt className="text-[length:var(--text-label)] text-muted-foreground">
              {t(settings.language, "insp.format")}
            </dt>
            <dd className="min-w-0 truncate font-mono text-[12.5px] text-foreground" title={format}>
              {format}
            </dd>
            <dt className="text-[length:var(--text-label)] text-muted-foreground">
              {t(settings.language, "lib.folderKind")}
            </dt>
            <dd
              className="min-w-0 truncate text-[12.5px] text-foreground"
              title={folderPath || undefined}
            >
              {folderName}
            </dd>
          </dl>
        </section>

        <div className="flex min-w-0 items-center gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface-2 px-3 py-1.5">
          <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={inspection.path}>
            {inspection.path}
          </p>
          <button
            type="button"
            aria-label={t(settings.language, "insp.copyPath")}
            title={copied ? t(settings.language, "insp.copied") : t(settings.language, "insp.copyHint")}
            onClick={copyPath}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-surface-3 hover:text-foreground"
          >
            {copied ? <IconCheck size={14} className="text-success" /> : <IconCopy size={14} />}
          </button>
        </div>

        <section
          aria-label={t(settings.language, "insp.tuning")}
          className="space-y-4 border-t border-border pt-4"
        >
          <h3 className="flex items-center gap-1.5 text-[length:var(--text-label)] font-medium text-muted-foreground">
            <IconSliders size={13} />
            {t(settings.language, "insp.tuning")}
          </h3>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              {t(settings.language, "insp.scaleMode")}
            </p>
            <SegmentedControl
              ariaLabel={t(settings.language, "insp.scaleAria")}
              options={scaleOptions.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey) }))}
              value={settings.scale}
              onChange={(scale) => onUpdateSettings({ scale })}
            />
          </div>

          <Slider
            label={t(settings.language, "insp.volume")}
            value={settings.volume}
            min={0}
            max={1}
            step={0.05}
            disabled={settings.muted}
            onChange={(volume) => onUpdateSettings({ volume })}
            format={(value) =>
              settings.muted ? t(settings.language, "insp.muted") : `${Math.round(value * 100)}%`
            }
          />

          <Switch
            label={t(settings.language, "insp.muteAudio")}
            checked={settings.muted}
            onChange={(muted) => onUpdateSettings({ muted })}
          />

          <Slider
            label={t(settings.language, "insp.playbackSpeed")}
            value={Math.min(2, Math.max(0.25, settings.rate))}
            min={0.25}
            max={2}
            step={0.25}
            onChange={(rate) => onUpdateSettings({ rate })}
            format={(value) => `${Number.isInteger(value) ? value.toFixed(1) : String(value)}x`}
          />

          <Switch
            label={t(settings.language, "insp.audioReactive")}
            description={t(settings.language, "insp.audioReactiveHint")}
            checked={settings.audioReactive}
            onChange={(audioReactive) => onUpdateSettings({ audioReactive })}
          />
        </section>
      </div>

      <footer className="shrink-0 border-t border-border bg-surface-1 p-4">
        <div className="grid gap-2">
          <Button
            variant="primary"
            size="md"
            className="w-full"
            disabled={!playable || applyPending}
            onClick={onApply}
          >
            <IconPlay size={14} />
            <span>
              {!playable
                ? t(settings.language, "insp.selectPlayable")
                : applyPending
                  ? t(settings.language, "insp.applying")
                  : isActiveOnScope
                    ? t(settings.language, "insp.applyTuning")
                    : t(settings.language, "insp.applyTo", { target: targetLabel(scope, settings.language, monitors) })}
            </span>
          </Button>

          {playable ? (
            <>
              <Button
                variant="secondary"
                size="md"
                className={`w-full ${isFavorite ? "text-warning" : ""}`}
                aria-pressed={isFavorite}
                aria-label={isFavorite ? t(settings.language, "insp.removeFavorite") : t(settings.language, "insp.addFavorite")}
                title={isFavorite ? t(settings.language, "insp.favorited") : t(settings.language, "insp.favorite")}
                onClick={() => onToggleFavorite(savedItem)}
              >
                <IconStar size={14} filled={isFavorite} />
                <span className="truncate">
                  {isFavorite ? t(settings.language, "insp.favorited") : t(settings.language, "insp.favorite")}
                </span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                className="w-full"
                aria-label={inPlaylist ? t(settings.language, "insp.inPlaylist") : t(settings.language, "insp.addToPlaylist")}
                title={inPlaylist ? t(settings.language, "insp.inPlaylist") : t(settings.language, "insp.addToPlaylist")}
                disabled={inPlaylist}
                onClick={() => onAddToPlaylist(savedItem)}
              >
                {inPlaylist ? <IconCheck size={14} /> : <IconPlus size={14} />}
                <span className="truncate">
                  {inPlaylist ? t(settings.language, "insp.inPlaylist") : t(settings.language, "insp.addToPlaylist")}
                </span>
              </Button>
            </>
          ) : null}

          <Button
            variant="secondary"
            size="md"
            className="w-full"
            title={t(settings.language, "insp.reveal")}
            onClick={() => void revealInFolder()}
          >
            <IconFolder size={14} />
            <span className="truncate">{t(settings.language, "insp.reveal")}</span>
          </Button>
        </div>
      </footer>
    </aside>
  );
}
