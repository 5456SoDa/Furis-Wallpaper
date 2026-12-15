import { useEffect, useRef, useState } from "react";
import { AppWindow, Images, ListMusic, Settings2 } from "lucide-react";
import { GLASS_PRESETS, type ManagerSettings } from "../settings";
import { formatBytes } from "../types";
import type { TelemetryReport } from "../types";
import { useFocusTrap } from "../hooks/useFocusTrap";
import type { ThemeMode } from "../settings";
import type { PageId } from "../types";
import { t, type Language } from "../i18n";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconKeyboard,
  IconMoon,
  IconPalette,
  IconRefresh,
  IconSun,
} from "./ui/Icons";

interface SidebarProps {
  page: PageId;
  onSelectPage: (page: PageId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  daemonRunning: boolean;
  reconnecting: boolean;
  onReconnect: () => void;
  displayCount: number;
  playlistCount: number;
  playlistActive: boolean;
  theme: ThemeMode;
  language: Language;
  onCycleTheme: () => void;
  onOpenShortcuts: () => void;
  telemetry?: TelemetryReport | null;
  onRestart?: () => void;
  settings?: Pick<ManagerSettings, "glassPreset" | "glassOpacity" | "acrylic">;
  onGlassChange?: (preset: number, opacity: number) => void;
  onViewEngineDetails?: () => void;
}

interface NavGroup {
  label: string;
  items: { id: PageId; label: string; badge?: string; activeDot?: boolean }[];
}

function pageIcon(id: PageId) {
  switch (id) {
    case "library":
      return <Images size={20} />;
    case "displays":
      return <AppWindow size={20} />;
    case "playlist":
      return <ListMusic size={20} />;
    case "settings":
      return <Settings2 size={20} />;
  }
}

export function Sidebar({
  page,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  daemonRunning,
  reconnecting,
  onReconnect,
  displayCount,
  playlistCount,
  playlistActive,
  theme,
  language,
  onCycleTheme,
  onOpenShortcuts,
  telemetry,
  onRestart,
  settings,
  onGlassChange,
  onViewEngineDetails,
}: SidebarProps) {
  const [engineOpen, setEngineOpen] = useState(false);
  const [glassOpen, setGlassOpen] = useState(false);
  const drawerRef = useRef<HTMLElement | null>(null);
  useFocusTrap(drawerRef, mobileOpen);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  const groups: NavGroup[] = [
    {
      label: t(language, "nav.workspace"),
      items: [
        { id: "library", label: t(language, "nav.library") },
        {
          id: "displays",
          label: t(language, "nav.displays"),
          badge: displayCount > 0 ? String(displayCount) : undefined,
        },
        {
          id: "playlist",
          label: t(language, "nav.playlist"),
          badge: playlistCount > 0 ? String(playlistCount) : undefined,
          activeDot: playlistActive,
        },
      ],
    },
    {
      label: t(language, "nav.system"),
      items: [{ id: "settings", label: t(language, "nav.settings") }],
    },
  ];

  const themeLabel = theme === "system" ? t(language, "nav.themeSystem") : theme === "dark" ? t(language, "nav.themeDark") : t(language, "nav.themeLight");
  const themeIcon = theme === "light" ? <IconSun size={16} /> : <IconMoon size={16} />;

  const railBody = (isMobileDrawer: boolean) => {
    const compact = collapsed && !isMobileDrawer;
    return (
      <div className="glass-chrome flex h-full flex-col justify-between text-sidebar-foreground select-none">
        <div>
          <div
            className={`flex h-[52px] items-center ${
              compact ? "justify-center px-2" : "justify-between px-4"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onSelectPage("library");
                if (isMobileDrawer) onCloseMobile();
              }}
              aria-label={t(language, "nav.home")}
              className="flex items-center gap-2.5 rounded-[var(--radius-sm)] py-1 text-left transition-opacity hover:opacity-90"
            >
              <img src="/icon-128.png" alt="" width={28} height={28} className="rounded-md" />
              {!compact ? (
                <div className="min-w-0 leading-tight">
                  <span className="block text-sm font-semibold tracking-tight text-foreground">
                    Furis
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(language, "nav.studio")}
                  </span>
                </div>
              ) : null}
            </button>

            {isMobileDrawer ? (
              <button
                type="button"
                aria-label={t(language, "nav.closeNav")}
                onClick={onCloseMobile}
                className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              >
                <IconClose size={16} />
              </button>
            ) : !compact ? (
              <button
                type="button"
                aria-label={t(language, "nav.collapse")}
                aria-expanded={!collapsed}
                onClick={onToggleCollapse}
                className="hidden size-7 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground md:flex"
                title={t(language, "nav.collapse")}
              >
                <IconChevronLeft size={15} />
              </button>
            ) : null}
          </div>

          {compact ? (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                aria-label={t(language, "nav.expand")}
                aria-expanded={!collapsed}
                onClick={onToggleCollapse}
                className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                title={t(language, "nav.expand")}
              >
                <IconChevronRight size={15} />
              </button>
            </div>
          ) : null}

          <nav aria-label={t(language, "nav.mainNav")} className="space-y-4 px-2.5 py-4">
            {groups.map((group) => (
              <div key={group.label}>
                {!compact ? (
                  <p className="mb-1.5 px-2.5 text-xs font-medium tracking-[0.06em] text-muted-foreground uppercase">
                    {group.label}
                  </p>
                ) : null}
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = page === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          aria-current={active ? "page" : undefined}
                          aria-label={compact ? item.label : undefined}
                          title={compact ? item.label : undefined}
                          onClick={() => {
                            onSelectPage(item.id);
                            if (isMobileDrawer) onCloseMobile();
                          }}
                                                      className={`group relative flex w-full items-center rounded-[var(--radius-md)] bg-transparent text-sm transition-[background-color,color] duration-[var(--dur-base)] ${
                            compact
                              ? "justify-center py-2.5"
                              : "justify-between px-3 py-2"
                          } ${
                            active
                              ? "bg-primary-tint font-semibold text-primary-ink"
                              : "font-medium text-sidebar-foreground/80 hover:bg-surface-2 hover:text-foreground"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r-full transition-opacity duration-[var(--dur-fast)] ${
                              active ? "bg-primary opacity-100" : "opacity-0"
                            }`}
                          />
                          <span className="flex items-center gap-2.5">
                            {pageIcon(item.id)}
                            {!compact ? <span>{item.label}</span> : null}
                          </span>
                          {!compact && (item.badge || item.activeDot) ? (
                            <span className="flex items-center gap-1.5">
                              {item.activeDot ? (
                                <span
                                  aria-hidden="true"
                                  className="size-1.5 rounded-full bg-success"
                                />
                              ) : null}
                              {item.badge ? (
                                <span className="tabular-nums text-xs font-medium text-muted-foreground">
                                  {item.badge}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="space-y-2 p-2.5">
          {compact ? (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                aria-label={daemonRunning ? t(language, "nav.engineConnected") : t(language, "nav.reconnectEngine")}
                title={daemonRunning ? t(language, "nav.engineConnected") : t(language, "nav.reconnectEngine")}
                onClick={onReconnect}
                disabled={reconnecting}
                className="flex size-9 items-center justify-center rounded-[var(--radius-md)] border border-border bg-card hover:bg-surface-2"
              >
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-full ${
                    daemonRunning ? "bg-success" : "bg-destructive"
                  }`}
                />
              </button>
              <button
                type="button"
                aria-label={themeLabel}
                title={themeLabel}
                onClick={onCycleTheme}
                className="flex size-9 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              >
                {themeIcon}
              </button>
              <button
                type="button"
                aria-label={t(language, "nav.shortcut")}
                title={t(language, "nav.shortcut")}
                onClick={onOpenShortcuts}
                className="flex size-9 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              >
                <IconKeyboard size={16} />
              </button>
            </div>
          ) : (
            <>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setEngineOpen((v) => !v); setGlassOpen(false); }}
                  aria-expanded={engineOpen}
                  aria-label={t(language, "nav.engineUsage")}
                  className="glass-panel w-full rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <span aria-hidden="true" className={`size-2 rounded-full ${daemonRunning ? "bg-success" : "bg-destructive"}`} />
                      {daemonRunning ? t(language, "nav.engineReady") : t(language, "nav.engineOffline")}
                    </span>
                    <span className="tabular-nums text-xs text-muted-foreground">
                      {telemetry?.engine_cpu != null ? `CPU ${Math.round(telemetry.engine_cpu * 100)}%` : ""}
                    </span>
                  </span>
                  <span className="mt-1 block tabular-nums text-xs text-muted-foreground">
                    {daemonRunning
                      ? displayCount === 1
                        ? t(language, "nav.activeDisplay")
                        : `${displayCount} ${t(language, "nav.activeDisplays")}`
                      : t(language, "nav.startDaemon")}
                  </span>
                </button>
                {engineOpen ? (
                  <div className="glass-overlay absolute inset-x-2 bottom-full z-30 mb-2 w-auto rounded-[var(--radius-md)] border p-3 shadow-[var(--shadow-overlay)]">
                    <p className="text-xs font-semibold text-foreground">{t(language, "nav.engineUsage")}</p>
                    <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                      <p className="flex justify-between"><span>{t(language, "nav.cpu")}</span><span className="tabular-nums text-foreground">{telemetry?.engine_cpu != null ? `${Math.round(telemetry.engine_cpu * 100)}%` : "–"}</span></p>
                      <p className="flex justify-between"><span>{t(language, "nav.ram")}</span><span className="tabular-nums text-foreground">{telemetry?.engine_ram_used ? formatBytes(telemetry.engine_ram_used) : "–"}</span></p>
                    </div>
                    <div className="mt-3 flex items-center gap-1.5">
                      <button type="button" disabled={reconnecting} onClick={() => { onReconnect(); }} aria-label={t(language, "nav.reconnectAria")} title={t(language, "nav.ensureDaemon")} className="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground disabled:opacity-45">
                        <IconRefresh size={13} className={reconnecting ? "animate-spin" : ""} />
                      </button>
                      {onRestart ? (
                        <button type="button" onClick={() => { onRestart(); setEngineOpen(false); }} className="flex-1 rounded-[var(--radius-sm)] border border-border bg-surface-1 px-2 py-1.5 text-xs font-medium text-foreground hover:bg-surface-2">{t(language, "nav.restart")}</button>
                      ) : null}
                      {onViewEngineDetails ? (
                        <button type="button" onClick={() => { onViewEngineDetails(); setEngineOpen(false); }} className="flex-1 rounded-[var(--radius-sm)] bg-primary px-2 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover">{t(language, "nav.viewDetails")}</button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setGlassOpen((v) => !v); setEngineOpen(false); }}
                  aria-expanded={glassOpen}
                  aria-label={t(language, "nav.glass")}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                >
                  <IconPalette size={16} />
                  <span className="truncate">{t(language, "nav.glass")}</span>
                  <span aria-hidden="true" className="ml-auto size-2.5 shrink-0 rounded-full border border-white/40" style={{ background: GLASS_PRESETS[settings?.glassPreset ?? 4]?.accent ?? "#E2E8F0" }} />
                </button>
                {glassOpen && settings && onGlassChange ? (
                  <div className="glass-overlay absolute inset-x-2 bottom-full z-30 mb-2 w-auto rounded-[var(--radius-md)] border p-3 shadow-[var(--shadow-overlay)]">
                    <p className="text-xs font-semibold text-foreground">{t(language, "nav.glass")}</p>
                    <div className="mt-2 grid grid-cols-5 gap-1.5">
                      {GLASS_PRESETS.map((preset, idx) => (
                        <button key={preset.name} type="button" onClick={() => onGlassChange(idx, preset.alpha)} aria-pressed={settings.glassPreset === idx} title={preset.name} aria-label={preset.name} className={`size-8 rounded-full border-2 transition-transform hover:scale-105 ${settings.glassPreset === idx ? "border-white ring-2 ring-primary" : "border-white/30"}`} style={{ background: preset.accent }} />
                      ))}
                    </div>
                    <label className="mt-3 block text-xs font-medium text-muted-foreground">{t(language, "nav.glassOpacity")}</label>
                    <input type="range" aria-label={t(language, "nav.glassOpacity")} min={0.15} max={0.85} step={0.01} value={settings.glassOpacity} onChange={(e) => onGlassChange(settings.glassPreset, Number(e.currentTarget.value))} className="mt-1 w-full accent-primary" />
                    <p className="mt-0.5 text-right tabular-nums text-xs text-muted-foreground">{Math.round(settings.glassOpacity * 100)}%</p>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onCycleTheme}
                  className="flex flex-1 items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                >
                  {themeIcon}
                  <span className="truncate">{themeLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenShortcuts}
                  aria-label={t(language, "nav.shortcut")}
                  title={t(language, "nav.shortcut")}
                  className="flex size-8 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                >
                  <IconKeyboard size={16} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        style={{ width: collapsed ? "var(--sidebar-w-collapsed)" : "var(--sidebar-w)" }}
        className="hidden shrink-0 md:block"
      >
        {railBody(false)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-black/50"
            onClick={onCloseMobile}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t(language, "nav.drawer")}
            className="glass-overlay relative z-10 w-64 max-w-[80vw] shadow-[var(--shadow-overlay)]"
          >
            {railBody(true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
