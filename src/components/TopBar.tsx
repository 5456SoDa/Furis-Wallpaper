import type { MonitorInfo, MonitorTarget, PageId, TelemetryReport } from "../types";
import { monitorLabel, targetLabel, targetKey } from "../types";
import { IconDisplay, IconMenu, IconPlus } from "./ui/Icons";
import { t, type Language, type TranslationKey } from "../i18n";
import { Button, SegmentedControl } from "./ui/Primitives";

interface TopBarProps {
  page: PageId;
  monitors: MonitorInfo[];
  scope: MonitorTarget;
  onChangeScope: (next: MonitorTarget) => void;
  telemetry: TelemetryReport | null;
  canApply: boolean;
  applyPending: boolean;
  onApply: () => void;
  onAdd: () => void;
  onOpenMobileNav: () => void;
  onOpenDisplays: () => void;
  onSearchFocus: () => void;
  language: Language;
}

const pageTitles: Record<PageId, { title: TranslationKey; hint: TranslationKey }> = {
  library: { title: "page.library.title", hint: "page.library.hint" },
  displays: { title: "page.displays.title", hint: "page.displays.hint" },
  playlist: { title: "page.playlist.title", hint: "page.playlist.hint" },
  import: { title: "page.import.title", hint: "page.import.hint" },
  settings: { title: "page.settings.title", hint: "page.settings.hint" },
};

export function TopBar({
  page,
  monitors,
  scope,
  onChangeScope,
  telemetry: _telemetry,
  canApply,
  applyPending,
  onApply,
  onAdd,
  onOpenMobileNav,
  language,
}: TopBarProps) {
  const meta = pageTitles[page];

  const showApply = page === "library" && canApply;

  const handleScopeKey = (value: string) => {
    if (value === "all") {
      onChangeScope({ kind: "all" });
    } else if (value.startsWith("connector:")) {
      onChangeScope({ kind: "connector", name: value.slice(10) });
    }
  };

  const scopeOptions = [
    { value: "all", label: t(language, "top.allDisplays") },
    ...monitors.map((monitor) => ({
      value: `connector:${monitor.connector}`,
      label: monitorLabel(monitor, language),
    })),
  ];

  return (
    <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-4 lg:px-6">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <button
          type="button"
          aria-label={t(language, "top.openNav")}
          title={t(language, "top.openNav")}
          onClick={onOpenMobileNav}
          className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface-1 text-foreground transition-colors hover:bg-surface-2 min-[900px]:hidden"
        >
          <IconMenu size={18} />
        </button>
        <div className="min-w-0">
          <h1
            className="truncate font-display font-semibold text-foreground"
            style={{
              fontSize: "var(--text-display)",
              lineHeight: "var(--lh-display)",
              letterSpacing: language === "th" ? 0 : "var(--tracking-display)",
            }}
          >
            {t(language, meta.title)}
          </h1>
          <p
            className="mt-0.5 hidden truncate text-muted-foreground sm:block"
            style={{ fontSize: "var(--text-caption)", lineHeight: "var(--lh-caption)" }}
          >
            {t(language, meta.hint)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {monitors.length <= 3 ? (
          <div className="flex min-w-0 max-w-[55vw] items-center">
            <SegmentedControl
              ariaLabel={t(language, "top.targetDisplay")}
              value={targetKey(scope)}
              onChange={handleScopeKey}
              options={scopeOptions}
            />
          </div>
        ) : monitors.length > 0 ? (
          <label className="flex min-w-0 max-w-[55vw] items-center gap-1.5 text-xs text-muted-foreground">
            <IconDisplay size={14} className="shrink-0" />
            <select
              aria-label={t(language, "top.targetDisplay")}
              value={targetKey(scope)}
              onChange={(event) => handleScopeKey(event.currentTarget.value)}
              className="h-8 min-w-0 max-w-full rounded-[var(--radius-md)] border border-border bg-input px-2.5 text-xs text-foreground"
            >
              <option value="all">{t(language, "top.allCount", { count: monitors.length })}</option>
              {monitors.map((monitor) => (
                <option key={monitor.connector} value={`connector:${monitor.connector}`}>
                  {monitorLabel(monitor, language)} · {monitor.width_px}×{monitor.height_px}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {page === "library" ? (
          <Button variant="secondary" size="md" onClick={onAdd} title={t(language, "nav.import")}>
            <IconPlus size={15} />
            <span>{t(language, "lib.add")}</span>
          </Button>
        ) : null}

        {showApply ? (
          <Button
            variant="primary"
            size="md"
            disabled={!canApply || applyPending}
            onClick={onApply}
            title={t(language, "top.applyTitle")}
          >
            <span>
              {applyPending
                ? t(language, "top.applying")
                : `${t(language, "top.applyTo")} ${targetLabel(scope, language, monitors)}`}
            </span>
          </Button>
        ) : null}
      </div>
    </header>
  );
}
