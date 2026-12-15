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
import { Badge, Button, EmptyState, IconButton, type BadgeTone } from "./ui/Primitives";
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
  return "radial-gradient(circle, color-mix(in srgb, var(--foreground) 10%, transparent) 1px, transparent 1px)";
}

function powerSourceLabel(
  language: Language,
  telemetry: TelemetryReport | null,
): string {
  if (!telemetry) return t(language, "disp.unknown");
  if (telemetry.on_battery) {
    return t(language, "disp.battery", {
      pct: Math.round(telemetry.battery * 100),
    });
  }
  if (telemetry.charging) {
    return t(language, "disp.charging", {
      pct: Math.round(telemetry.battery * 100),
    });
  }
  return t(language, "disp.ac");
}

function stateInfo(
  assigned: WallpaperStatus | undefined,
  language: Language,
): { tone: BadgeTone; label: string } {
  if (!assigned) return { tone: "neutral", label: t(language, "disp.idle") };
  if (assigned.state === "playing") {
    return { tone: "success", label: t(language, "disp.playing") };
  }
  if (assigned.state === "paused") {
    return { tone: "warning", label: t(language, "disp.paused") };
  }
  return { tone: "danger", label: t(language, "disp.failed") };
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

  const ramFraction = telemetry
    ? telemetry.ram_fraction > 0
      ? telemetry.ram_fraction
      : telemetry.ram_total > 0
        ? telemetry.ram_used / telemetry.ram_total
        : 0
    : 0;
  const ramPct = Math.max(0, Math.min(100, Math.round(ramFraction * 100)));

  const primaryMonitor = monitors.find((m) => m.primary) ?? monitors[0] ?? null;
  const primaryRefresh = primaryMonitor
    ? formatRefreshHz(primaryMonitor.refresh_millihz)
    : null;
  const powerText = powerSourceLabel(language, telemetry);

  return (
    <div className="space-y-5">
      {/* Header meta line: outputs, power source, primary display mode. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-muted-foreground">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${daemonRunning ? "bg-success" : "bg-destructive"}`}
          />
          <Badge tone={daemonRunning ? "success" : "danger"} dot>
            {daemonRunning ? t(language, "disp.connected") : t(language, "disp.stopped")}
          </Badge>
        </div>

        <span aria-hidden="true" className="text-faint-foreground">·</span>
        <span>
          {daemonRunning ? (
            <>
              <span className="font-mono tabular-nums text-foreground">{monitors.length}</span>{" "}
              {t(language, monitors.length === 1 ? "disp.outputOne" : "disp.outputMany")}
            </>
          ) : (
            t(language, "disp.offline")
          )}
        </span>

        <span aria-hidden="true" className="text-faint-foreground">·</span>
        <span>
          {t(language, "disp.power")}:{" "}
          <strong className="font-medium text-foreground">{powerText}</strong>
        </span>

        {primaryMonitor ? (
          <>
            <span aria-hidden="true" className="text-faint-foreground">·</span>
            <span className="font-mono tabular-nums text-foreground">
              {primaryMonitor.width_px}×{primaryMonitor.height_px}
              {primaryRefresh ? ` @ ${primaryRefresh}` : ""}
            </span>
          </>
        ) : null}
      </div>

      <div className="grid gap-5 min-[1200px]:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          {/* Wall canvas with proportional monitor frames. */}
          <section aria-label={t(language, "disp.topology")} className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-foreground">
                  {t(language, "disp.wall")}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t(language, "disp.topologyHint")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {wallpapers.length > 0 && (anyPlaying || anyPaused) ? (
                  anyPlaying ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => onPauseTarget({ kind: "all" }, true)}
                    >
                      <IconPause size={13} />
                      <span>{t(language, "disp.pauseAll")}</span>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => onPauseTarget({ kind: "all" }, false)}
                    >
                      <IconPlay size={13} />
                      <span>{t(language, "disp.resumeAll")}</span>
                    </Button>
                  )
                ) : null}
                <Button
                  variant={selected.kind === "all" ? "primary" : "outline"}
                  size="sm"
                  onClick={() => onSelect({ kind: "all" })}
                >
                  {t(language, "disp.targetAll")}
                </Button>
              </div>
            </div>

            {monitors.length === 0 ? (
              <EmptyState
                icon={<IconDisplay size={20} />}
                title={t(language, "disp.noDisplays")}
                description={t(language, "disp.noDisplaysHint")}
              />
            ) : (
              <div
                className="flex max-w-full flex-wrap items-end justify-center gap-5 overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-1 p-4"
                style={{ backgroundImage: dotBackground(), backgroundSize: "16px 16px" }}
              >
                {monitors.map((monitor) => {
                  const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                  const isTargeted =
                    selected.kind === "all" ||
                    (selected.kind === "connector" && selected.name === monitor.connector);
                  const assigned = wallpaperFor(monitor.connector, wallpapers);
                  const thumbPath = assigned?.id
                    ? assigned.id.startsWith("local:")
                      ? assigned.id.slice(6)
                      : assigned.id
                    : null;
                  const thumb = thumbPath ? thumbnails?.[thumbPath] : undefined;
                  const aspect = monitor.width_px / Math.max(1, monitor.height_px);
                  const frameHeight = 112;
                  const frameWidth = Math.round(Math.min(260, Math.max(120, frameHeight * aspect)));
                  const label = monitorLabel(monitor, language);
                  const refresh = formatRefreshHz(monitor.refresh_millihz);
                  const isPaused = assigned?.state === "paused";
                  const state = stateInfo(assigned, language);
                  const title = assigned
                    ? wallpaperDisplayTitle(assigned.id)
                    : t(language, "disp.empty");
                  const caption = `${monitor.width_px}×${monitor.height_px}${
                    monitor.scale !== 1
                      ? ` · ${t(language, "disp.scaleSuffix", { scale: monitor.scale })}`
                      : ""
                  }${refresh ? ` · ${refresh}` : ""}`;

                  return (
                    <div key={monitor.connector} className="flex flex-col items-center gap-2">
                      <div
                        className="relative max-w-full"
                        style={{ width: frameWidth, height: frameHeight }}
                      >
                        <button
                          type="button"
                          onClick={() => onSelect(target)}
                          aria-label={`${label} (${monitor.connector})`}
                          aria-pressed={isTargeted}
                          title={`${label} · ${monitor.connector}`}
                          className={`absolute inset-0 flex h-full w-full flex-col justify-between overflow-hidden rounded-[var(--radius-md)] border p-2.5 text-left transition-[border-color,box-shadow] duration-150 ${
                            isTargeted
                              ? "border-primary ring-2 ring-primary"
                              : "border-border-strong hover:border-primary/60"
                          }`}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt=""
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                          ) : null}
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/15 to-black/80"
                          />
                          <span className="relative flex min-w-0 items-center gap-1.5 pr-8">
                            {monitor.primary ? (
                              <span
                                aria-hidden="true"
                                title={t(language, "disp.primary")}
                                className="size-1.5 shrink-0 rounded-full bg-primary"
                              />
                            ) : null}
                            <span
                              className="truncate text-xs font-semibold text-white"
                              title={`${label} · ${monitor.connector}`}
                            >
                              {label}
                            </span>
                          </span>
                          <span className="relative flex min-w-0 flex-col gap-1">
                            <span className="flex min-w-0">
                              <span className="inline-flex min-w-0 max-w-full rounded-full bg-surface-1 p-0.5">
                                <Badge tone={state.tone} dot className="max-w-full truncate">
                                  {state.label}
                                </Badge>
                              </span>
                            </span>
                            <span
                              className="block truncate text-[11.5px] font-medium text-white"
                              title={title}
                            >
                              {title}
                            </span>
                            <span
                              className="block truncate font-mono text-[10px] tabular-nums text-white/80"
                              title={caption}
                            >
                              {monitor.width_px}×{monitor.height_px}
                              {monitor.scale !== 1 ? ` · ${monitor.scale}x` : ""}
                            </span>
                          </span>
                        </button>
                        {assigned ? (
                          <IconButton
                            size="sm"
                            variant="secondary"
                            className="absolute right-1.5 top-1.5 z-10"
                            disabled={pending}
                            label={isPaused ? t(language, "disp.resume") : t(language, "disp.pause")}
                            onClick={() => onPauseTarget(target, !isPaused)}
                          >
                            {isPaused ? <IconPlay size={13} /> : <IconPause size={13} />}
                          </IconButton>
                        ) : null}
                      </div>
                      {/* Simple monitor stand */}
                      <span aria-hidden="true" className="flex flex-col items-center">
                        <span className="h-3 w-1.5 bg-border-strong/70" />
                        <span className="h-1 w-16 rounded-full bg-border-strong/70" />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Per-display rows with assignment and quick actions. */}
          {monitors.length > 0 ? (
            <section
              aria-label={t(language, "disp.assigned")}
              className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-1"
            >
              <div className="divide-y divide-border">
                {monitors.map((monitor) => {
                  const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                  const assigned = wallpaperFor(monitor.connector, wallpapers);
                  const isSelected =
                    selected.kind === "connector" && selected.name === monitor.connector;
                  const refresh = formatRefreshHz(monitor.refresh_millihz);
                  const isPaused = assigned?.state === "paused";
                  const label = monitorLabel(monitor, language);
                  const state = stateInfo(assigned, language);
                  const assignedTitle = assigned
                    ? wallpaperDisplayTitle(assigned.id)
                    : t(language, "disp.desktopDefault");
                  const meta = `${monitor.connector} · ${monitor.width_px} × ${monitor.height_px}${
                    monitor.scale !== 1
                      ? ` · ${t(language, "disp.scaleSuffix", { scale: monitor.scale })}`
                      : ""
                  }${refresh ? ` · ${refresh}` : ""}`;

                  return (
                    <article
                      key={monitor.connector}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                        isSelected ? "bg-primary-tint" : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1 basis-[220px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="truncate text-[13px] font-semibold text-foreground"
                            title={`${label} · ${monitor.connector}`}
                          >
                            {label}
                          </span>
                          {monitor.primary ? (
                            <Badge tone="accent">{t(language, "disp.primary")}</Badge>
                          ) : null}
                          <Badge tone={state.tone} dot>
                            {state.label}
                          </Badge>
                        </div>
                        <p
                          className="mt-0.5 truncate font-mono text-[11.5px] tabular-nums text-muted-foreground"
                          title={meta}
                        >
                          {meta}
                        </p>
                        <p
                          className="mt-1 truncate text-[13px] text-foreground"
                          title={assignedTitle}
                        >
                          {assignedTitle}
                        </p>
                        {assigned?.message ? (
                          <p
                            className={`mt-1 text-xs ${
                              assigned.state === "failed"
                                ? "text-destructive"
                                : "text-muted-foreground"
                            }`}
                          >
                            {assigned.message}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={isSelected ? "primary" : "outline"}
                          onClick={() => onSelect(target)}
                        >
                          {isSelected
                            ? t(language, "disp.targeted")
                            : t(language, "disp.selectOutput")}
                        </Button>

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
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={pending}
                              onClick={() => onClearTarget(target)}
                            >
                              <IconStop size={13} />
                              <span>{t(language, "disp.clear")}</span>
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        {/* Meters panel */}
        <aside
          aria-label={t(language, "disp.meters")}
          className="min-w-0 space-y-3"
        >
          <div className="rounded-[var(--radius-lg)] border border-border bg-surface-1 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${daemonRunning ? "bg-success" : "bg-destructive"}`}
                />
                <span className="truncate text-[13px] font-medium text-foreground">
                  {t(language, "disp.engine")}
                </span>
              </div>
              <Badge tone={daemonRunning ? "success" : "danger"} dot>
                {daemonRunning ? t(language, "disp.connected") : t(language, "disp.stopped")}
              </Badge>
            </div>

            <div className="mt-4 space-y-5">
              {/* CPU */}
              <div title={t(language, "disp.appUsageHint")}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <IconCpu size={14} className="shrink-0" />
                    <span className="truncate">{t(language, "disp.cpu")}</span>
                  </span>
                  <span className="font-mono text-2xl font-semibold leading-none tabular-nums text-foreground">
                    {engineCpuPct !== null ? `${engineCpuPct}%` : "–"}
                  </span>
                </div>
                <div className="mt-2">
                  <Sparkline samples={engineHistory} id="furis-cpu-spark" />
                </div>
                {!telemetry ? (
                  <p className="mt-1 text-[11.5px] text-muted-foreground">
                    {t(language, "disp.waiting")}
                  </p>
                ) : null}
              </div>

              {/* RAM */}
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="text-xs text-muted-foreground">
                    {t(language, "disp.ram")}
                  </span>
                  <span className="font-mono text-[13px] tabular-nums text-foreground">
                    {telemetry
                      ? `${formatBytes(telemetry.ram_used)} / ${formatBytes(telemetry.ram_total)}`
                      : "–"}
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-3"
                  role="presentation"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300 ease-[var(--ease-out)]"
                    style={{ width: `${ramPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                  <span className="truncate">{t(language, "disp.engineRam")}</span>
                  <span className="shrink-0 font-mono tabular-nums text-foreground">
                    {engineRamUsed ? formatBytes(engineRamUsed) : "–"}
                  </span>
                </div>
              </div>

              {/* Network */}
              <div>
                <p className="text-xs text-muted-foreground">{t(language, "disp.network")}</p>
                <dl className="mt-1.5 grid grid-cols-2 gap-2">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <dt className="font-mono text-[11.5px] text-muted-foreground">Rx</dt>
                    <dd className="truncate font-mono text-[13px] tabular-nums text-foreground">
                      {telemetry ? `${formatBytes(telemetry.net_rx)}/s` : "–"}
                    </dd>
                  </div>
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <dt className="font-mono text-[11.5px] text-muted-foreground">Tx</dt>
                    <dd className="truncate font-mono text-[13px] tabular-nums text-foreground">
                      {telemetry ? `${formatBytes(telemetry.net_tx)}/s` : "–"}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Power + focus */}
              <dl className="space-y-2 border-t border-border pt-3 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">{t(language, "disp.power")}</dt>
                  <dd className="min-w-0 text-right font-medium text-foreground">{powerText}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">{t(language, "disp.focus")}</dt>
                  <dd className="min-w-0 text-right font-medium text-foreground">
                    {telemetry?.fullscreen
                      ? t(language, "disp.fullscreenDetected")
                      : t(language, "disp.desktopClear")}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
