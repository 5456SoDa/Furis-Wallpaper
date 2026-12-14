import type {
  MonitorInfo,
  MonitorTarget,
  TelemetryReport,
  WallpaperStatus,
} from "../types";
import {
  formatBytes,
  formatRefreshHz,
  monitorLabel,
  wallpaperDisplayTitle,
  wallpaperFor,
} from "../types";
import {
  IconCpu,
  IconDisplay,
  IconPause,
  IconPlay,
  IconStop,
} from "./ui/Icons";
import { Badge, Button, EmptyState } from "./ui/Primitives";
import { t, type Language } from "../i18n";

interface DisplaySelectorProps {
  language: Language;
  monitors: MonitorInfo[];
  wallpapers: WallpaperStatus[];
  selected: MonitorTarget;
  onSelect: (target: MonitorTarget) => void;
  onPauseTarget: (target: MonitorTarget, paused: boolean) => void;
  onClearTarget: (target: MonitorTarget) => void;
  telemetry: TelemetryReport | null;
  cpuHistory: number[];
  ramHistory: number[];
  daemonRunning: boolean;
  pending: boolean;
  thumbnails?: Record<string, string>;
}

function Sparkline({
  samples,
  id,
}: {
  samples: number[];
  id: string;
}) {
  const points = samples.length >= 2 ? samples : [0, ...samples];
  const width = 180;
  const height = 36;
  const maxIndex = Math.max(1, points.length - 1);

  const coords = points.map((pct, index) => {
    const x = (index / maxIndex) * width;
    const clamped = Math.max(0, Math.min(100, pct));
    const y = height - (clamped / 100) * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePoints = coords.join(" ");
  const areaPath = `M 0,${height} L ${coords.join(" L ")} L ${width},${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${id})`} />
      <polyline
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={linePoints}
      />
    </svg>
  );
}

function dotBackground(): string {
  return "radial-gradient(circle, rgb(255 255 255 / 0.07) 1px, transparent 1px)";
}

export function DisplaySelector({
  language,
  monitors,
  wallpapers,
  selected,
  onSelect,
  onPauseTarget,
  onClearTarget,
  telemetry,
  cpuHistory,
  ramHistory,
  daemonRunning,
  pending,
  thumbnails,
}: DisplaySelectorProps) {
  const engineCpuPct = telemetry?.engine_cpu != null ? Math.round(telemetry.engine_cpu * 100) : null;
  const engineRamUsed = telemetry?.engine_ram_used ?? null;
  const anyPlaying = wallpapers.some((w) => w.state === "playing");
  const anyPaused = wallpapers.some((w) => w.state === "paused");

  // The store streams the engine's own CPU history (see useDaemonStore).
  const engineHistory = cpuHistory.length > 0 ? cpuHistory : [engineCpuPct ?? 0];

  return (
    <div className="space-y-6">
      {/* Furis-only usage summary (spec step 4): a slim bar, not big
          whole-machine CPU/RAM/Net cards. */}
      <section aria-label={t(language, "disp.aria")} className="glass-panel flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[var(--radius-lg)] border border-primary/25 bg-primary-tint px-5 py-4">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-2 rounded-full ${daemonRunning ? "bg-success" : "bg-destructive"}`} />
          <span className="text-sm font-semibold text-foreground">
            {daemonRunning ? `${monitors.length} ${t(language, monitors.length === 1 ? "disp.outputOne" : "disp.outputMany")}` : t(language, "disp.offline")}
          </span>
          <Badge tone={daemonRunning ? "success" : "danger"} dot>
            {daemonRunning ? t(language, "disp.connected") : t(language, "disp.stopped")}
          </Badge>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <IconCpu size={14} />
          <span>{t(language, "disp.cpu")}</span>
          <span className="tabular-nums text-sm font-bold text-foreground">{engineCpuPct !== null ? `${engineCpuPct}%` : "–"}</span>
          <span className="hidden w-28 sm:block">
            <Sparkline samples={engineHistory.length ? engineHistory : [engineCpuPct ?? 0]} id="furis-cpu-spark" />
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{t(language, "disp.engineRam")}</span>
          <span className="tabular-nums text-sm font-bold text-foreground">{engineRamUsed ? formatBytes(engineRamUsed) : "–"}</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            {t(language, "disp.power")}:{" "}
            <strong className="font-medium text-foreground">
              {telemetry
                ? telemetry.on_battery
                  ? t(language, "disp.battery", { pct: Math.round(telemetry.battery * 100) })
                  : telemetry.charging
                    ? t(language, "disp.charging", { pct: Math.round(telemetry.battery * 100) })
                    : t(language, "disp.ac")
                : t(language, "disp.unknown")}
            </strong>
          </span>
          <span>
            {t(language, "disp.focus")}:{" "}
            <strong className="font-medium text-foreground">
              {telemetry?.fullscreen ? t(language, "disp.fullscreenDetected") : t(language, "disp.desktopClear")}
            </strong>
          </span>
        </div>

        <p className="w-full text-xs text-muted-foreground">{t(language, "disp.appUsageHint")}</p>

        {wallpapers.length > 0 && (anyPlaying || anyPaused) ? (
          <div className="flex items-center gap-1.5">
            {anyPlaying ? (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => onPauseTarget({ kind: "all" }, true)}>
                <IconPause size={13} />
                <span>{t(language, "disp.pauseAll")}</span>
              </Button>
            ) : (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => onPauseTarget({ kind: "all" }, false)}>
                <IconPlay size={13} />
                <span>{t(language, "disp.resumeAll")}</span>
              </Button>
            )}
          </div>
        ) : null}
        {/* ramHistory retained for prop compatibility; not rendered as whole-machine RAM. */}
        <span className="sr-only">{ramHistory.length}</span>
      </section>

      {/* Spatial display arrangement with thumbnails inside the frames. */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{t(language, "disp.topology")}</h2>
            <p className="text-xs text-muted-foreground">{t(language, "disp.topologyHint")}</p>
          </div>
          <Button
            variant={selected.kind === "all" ? "primary" : "outline"}
            size="sm"
            onClick={() => onSelect({ kind: "all" })}
          >
            {t(language, "disp.targetAll")}
          </Button>
        </div>

        {monitors.length === 0 ? (
          <EmptyState
            icon={<IconDisplay size={20} />}
            title={t(language, "disp.noDisplays")}
            description={t(language, "disp.noDisplaysHint")}
          />
        ) : (
          <>
            <div
              className="glass-panel flex flex-wrap items-end justify-center gap-6 rounded-[var(--radius-lg)] border p-6"
              style={{ backgroundImage: dotBackground(), backgroundSize: "18px 18px" }}
            >
              {monitors.map((monitor) => {
                const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                const isTargeted =
                  selected.kind === "all" ||
                  (selected.kind === "connector" && selected.name === monitor.connector);
                const assigned = wallpaperFor(monitor.connector, wallpapers);
                const thumbPath = assigned?.id ? (assigned.id.startsWith("local:") ? assigned.id.slice(6) : assigned.id) : null;
                const thumb = thumbPath ? thumbnails?.[thumbPath] : undefined;
                const aspect = monitor.width_px / Math.max(1, monitor.height_px);
                const frameHeight = 112;
                const frameWidth = Math.round(Math.min(260, Math.max(120, frameHeight * aspect)));
                const label = monitorLabel(monitor, language);

                return (
                  <div key={monitor.connector} className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelect(target)}
                      style={{ width: frameWidth, height: frameHeight }}
                      aria-label={label}
                      aria-pressed={isTargeted}
                      className={`glass-panel relative flex flex-col justify-between overflow-hidden rounded-[var(--radius-md)] border-2 p-3 text-left transition-[border-color,box-shadow,transform] duration-150 ${
                        isTargeted
                          ? "border-primary shadow-md"
                          : "border-border-strong/60 hover:border-border-strong"
                      }`}
                    >
                      {thumb ? (
                        <img src={thumb} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      ) : null}
                      <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" aria-hidden="true" />
                      <span className="relative flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white drop-shadow">
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-white/90" />
                          {label}
                        </span>
                        {monitor.primary ? (
                          <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-medium text-white">
                            {t(language, "disp.primary")}
                          </span>
                        ) : null}
                      </span>
                      <span className="relative">
                        <span className="block truncate text-xs font-medium text-white drop-shadow">
                          {assigned ? wallpaperDisplayTitle(assigned.id) : t(language, "disp.empty")}
                        </span>
                        <span className="block tabular-nums font-mono text-[10px] text-white/80">
                          {monitor.width_px}×{monitor.height_px}
                        </span>
                      </span>
                    </button>
                    {/* Simple monitor stand */}
                    <span aria-hidden="true" className="flex flex-col items-center">
                      <span className="h-3 w-1.5 bg-border-strong/70" />
                      <span className="h-1 w-16 rounded-full bg-border-strong/70" />
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {monitors.map((monitor) => {
                const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                const assigned = wallpaperFor(monitor.connector, wallpapers);
                const isSelected =
                  selected.kind === "connector" && selected.name === monitor.connector;
                const refresh = formatRefreshHz(monitor.refresh_millihz);
                const isPaused = assigned?.state === "paused";
                const isFailed = assigned?.state === "failed";
                const label = monitorLabel(monitor, language);

                return (
                  <article
                    key={monitor.connector}
                    className={`glass-panel flex flex-col justify-between rounded-[var(--radius-lg)] border p-5 transition-colors ${
                      isSelected ? "border-primary ring-1 ring-primary" : ""
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-primary-ink">{label}</span>
                            {monitor.primary ? <Badge tone="accent">{t(language, "disp.primary")}</Badge> : null}
                          </div>
                          <p className="mt-0.5 tabular-nums font-mono text-xs text-muted-foreground">
                            {monitor.width_px} × {monitor.height_px}
                            {monitor.scale !== 1 ? ` · ${t(language, "disp.scaleSuffix", { scale: monitor.scale })}` : ""}
                            {refresh ? ` · ${refresh}` : ""}
                          </p>
                        </div>

                        {assigned ? (
                          <Badge tone={isFailed ? "danger" : isPaused ? "warning" : "success"} dot>
                            {assigned.state === "playing"
                              ? t(language, "disp.playing")
                              : assigned.state === "paused"
                                ? t(language, "disp.paused")
                                : t(language, "disp.failed")}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">{t(language, "disp.idle")}</Badge>
                        )}
                      </div>

                      <div className="mt-4 rounded-[var(--radius-md)] border border-border bg-surface-2/60 px-3 py-2.5">
                        <p className="text-xs font-medium text-muted-foreground">{t(language, "disp.assigned")}</p>
                        <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                          {assigned ? wallpaperDisplayTitle(assigned.id) : t(language, "disp.desktopDefault")}
                        </p>
                        {assigned?.message ? (
                          <p className={`mt-1 text-xs ${assigned.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                            {assigned.message}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <Button size="sm" variant={isSelected ? "primary" : "outline"} onClick={() => onSelect(target)}>
                        {isSelected ? t(language, "disp.targeted") : t(language, "disp.selectOutput")}
                      </Button>

                      <div className="flex items-center gap-1.5">
                        {assigned ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={pending}
                              onClick={() => onPauseTarget(target, !isPaused)}
                            >
                              {isPaused ? <IconPlay size={13} /> : <IconPause size={13} />}
                              <span>{isPaused ? t(language, "disp.resume") : t(language, "disp.pause")}</span>
                            </Button>
                            <Button size="sm" variant="destructive" disabled={pending} onClick={() => onClearTarget(target)}>
                              <IconStop size={13} />
                              <span>{t(language, "disp.clear")}</span>
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
