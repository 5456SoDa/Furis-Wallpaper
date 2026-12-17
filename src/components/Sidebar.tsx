import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatBytes } from "../types";
import type { TelemetryReport } from "../types";
import { useFocusTrap } from "../hooks/useFocusTrap";
import type { ThemeMode } from "../settings";
import type { PageId } from "../types";
import { t, type Language } from "../i18n";
import { IconButton } from "./ui/Primitives";
import {
  FurisMark,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconKeyboard,
  IconMoon,
  IconRefresh,
  IconSun,
  NavDisplays,
  NavImport,
  NavLibrary,
  NavPlaylist,
  NavSettings,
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
  onViewEngineDetails?: () => void;
}

interface NavItem {
  id: PageId;
  label: string;
  icon: ReactNode;
  badge?: string;
  activeDot?: boolean;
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
  onViewEngineDetails,
}: SidebarProps) {
  const [engineOpen, setEngineOpen] = useState(false);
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

  // The engine popover closes on a click outside it or on Escape.
  useEffect(() => {
    if (!engineOpen) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-engine-popover]")) return;
      setEngineOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEngineOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [engineOpen]);

  const items: NavItem[] = [
    {
      id: "library",
      label: t(language, "nav.library"),
      icon: <NavLibrary size={18} />,
    },
    {
      id: "displays",
      label: t(language, "nav.displays"),
      icon: <NavDisplays size={18} />,
      badge: displayCount > 0 ? String(displayCount) : undefined,
    },
    {
      id: "playlist",
      label: t(language, "nav.playlist"),
      icon: <NavPlaylist size={18} />,
      badge: playlistCount > 0 ? String(playlistCount) : undefined,
      activeDot: playlistActive,
    },
    {
      id: "import",
      label: t(language, "nav.import"),
      icon: <NavImport size={18} />,
    },
    {
      id: "settings",
      label: t(language, "nav.settings"),
      icon: <NavSettings size={18} />,
    },
  ];

  const themeLabel =
    theme === "system"
      ? t(language, "nav.themeSystem")
      : theme === "dark"
        ? t(language, "nav.themeDark")
        : t(language, "nav.themeLight");
  const themeIcon = theme === "light" ? <IconSun size={16} /> : <IconMoon size={16} />;

  const engineLabel = daemonRunning
    ? t(language, "nav.engineReady")
    : t(language, "nav.engineOffline");

  const enginePopover = (compact: boolean) => (
    <div
      role="dialog"
      aria-label={t(language, "nav.enginePopover")}
      data-engine-popover
      className={`absolute z-30 rounded-[var(--radius-md)] border border-border bg-popover p-3 shadow-[var(--shadow-overlay)] ${
        compact ? "bottom-full left-2 mb-2 w-56" : "inset-x-2 bottom-full mb-2"
      }`}
    >
      <p className="text-xs font-semibold text-foreground">
        {t(language, "nav.enginePopover")}
      </p>
      <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">
        <p className="flex justify-between gap-3">
          <span>{t(language, "nav.cpu")}</span>
          <span className="font-mono tabular-nums text-foreground">
            {telemetry?.engine_cpu != null ? `${Math.round(telemetry.engine_cpu * 100)}%` : "–"}
          </span>
        </p>
        <p className="flex justify-between gap-3">
          <span>{t(language, "nav.ram")}</span>
          <span className="font-mono tabular-nums text-foreground">
            {telemetry?.engine_ram_used ? formatBytes(telemetry.engine_ram_used) : "–"}
          </span>
        </p>
        <p className="flex justify-between gap-3">
          <span>{t(language, "nav.displays")}</span>
          <span className="font-mono tabular-nums text-foreground">{displayCount}</span>
        </p>
        <p className="text-muted-foreground">
          {daemonRunning
            ? displayCount === 1
              ? t(language, "nav.activeDisplay")
              : `${displayCount} ${t(language, "nav.activeDisplays")}`
            : t(language, "nav.startDaemon")}
        </p>
      </div>
      <div className="mt-3 flex items-center gap-1.5">
        <IconButton
          size="sm"
          variant="secondary"
          label={t(language, "nav.reconnectAria")}
          disabled={reconnecting}
          onClick={() => {
            onReconnect();
          }}
        >
          <IconRefresh size={13} className={reconnecting ? "animate-spin" : ""} />
        </IconButton>
        {onRestart ? (
          <button
            type="button"
            onClick={() => {
              onRestart();
              setEngineOpen(false);
            }}
            className="min-h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-border bg-surface-1 px-2 py-1.5 text-xs font-medium leading-tight break-words whitespace-normal text-foreground hover:bg-surface-3"
          >
            {t(language, "nav.restart")}
          </button>
        ) : null}
        {onViewEngineDetails ? (
          <button
            type="button"
            onClick={() => {
              onViewEngineDetails();
              setEngineOpen(false);
            }}
            className="min-h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] bg-primary px-2 py-1.5 text-xs font-medium leading-tight break-words whitespace-normal text-primary-foreground hover:bg-primary-hover"
          >
            {t(language, "nav.viewDetails")}
          </button>
        ) : null}
      </div>
    </div>
  );

  const railBody = (isMobileDrawer: boolean) => {
    const compact = collapsed && !isMobileDrawer;
    return (
      <div className="flex h-full flex-col justify-between bg-sidebar text-sidebar-foreground select-none">
        <div className="min-w-0">
          <div
            className={`flex h-14 items-center ${
              compact ? "justify-center px-2" : "justify-between gap-2 px-4"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onSelectPage("library");
                if (isMobileDrawer) onCloseMobile();
              }}
              aria-label={t(language, "nav.home")}
              className="flex min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] py-1 text-left transition-colors hover:bg-surface-2"
            >
              <FurisMark size={28} className="shrink-0" />
              {!compact ? (
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate font-display text-[17px] font-semibold tracking-[-0.01em] text-foreground">
                    Furis
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {t(language, "nav.studio")}
                  </span>
                </span>
              ) : null}
            </button>

            {isMobileDrawer ? (
              <IconButton
                size="sm"
                label={t(language, "nav.closeNav")}
                onClick={onCloseMobile}
              >
                <IconClose size={16} />
              </IconButton>
            ) : !compact ? (
              <IconButton
                size="sm"
                label={t(language, "nav.collapse")}
                aria-expanded={!collapsed}
                onClick={onToggleCollapse}
              >
                <IconChevronLeft size={15} />
              </IconButton>
            ) : null}
          </div>

          {compact ? (
            <div className="flex justify-center pt-1">
              <IconButton
                size="sm"
                label={t(language, "nav.expand")}
                aria-expanded={!collapsed}
                onClick={onToggleCollapse}
              >
                <IconChevronRight size={15} />
              </IconButton>
            </div>
          ) : null}

          <nav aria-label={t(language, "nav.mainNav")} className="px-2.5 py-3">
            <ul className="space-y-0.5">
              {items.map((item) => {
                const active = page === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      aria-label={compact ? item.label : undefined}
                      title={item.label}
                      onClick={() => {
                        onSelectPage(item.id);
                        if (isMobileDrawer) onCloseMobile();
                      }}
                      className={`group relative flex w-full items-center rounded-[var(--radius-md)] text-[13.5px] font-medium transition-[background-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
                        compact ? "justify-center px-2 py-2.5" : "justify-between gap-2 px-3 py-2.5"
                      } ${
                        active
                          ? "bg-surface-3 text-foreground"
                          : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full bg-primary transition-opacity duration-[var(--dur-fast)] ${
                          active ? "opacity-100" : "opacity-0"
                        }`}
                      />
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="flex shrink-0 items-center justify-center">
                          {item.icon}
                        </span>
                        {!compact ? <span className="truncate">{item.label}</span> : null}
                      </span>
                      {!compact && (item.badge || item.activeDot) ? (
                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.activeDot ? (
                            <span
                              aria-hidden="true"
                              className="size-1.5 rounded-full bg-success"
                            />
                          ) : null}
                          {item.badge ? (
                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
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
          </nav>
        </div>

        <div className="space-y-2 p-2.5">
          {compact ? (
            <div className="flex flex-col items-center gap-1.5">
              <div className="relative">
                <button
                  type="button"
                  data-engine-popover
                  onClick={() => setEngineOpen((v) => !v)}
                  aria-expanded={engineOpen}
                  aria-label={`${t(language, "nav.enginePopover")}: ${engineLabel}`}
                  title={engineLabel}
                  className="flex size-9 items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface-1 transition-colors hover:bg-surface-2"
                >
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${
                      daemonRunning ? "bg-success" : "bg-destructive"
                    }`}
                  />
                </button>
                {engineOpen ? enginePopover(true) : null}
              </div>
              <IconButton size="sm" label={themeLabel} onClick={onCycleTheme}>
                {themeIcon}
              </IconButton>
              <IconButton
                size="sm"
                label={t(language, "nav.shortcut")}
                onClick={onOpenShortcuts}
              >
                <IconKeyboard size={16} />
              </IconButton>
            </div>
          ) : (
            <>
              <div className="relative">
                <button
                  type="button"
                  data-engine-popover
                  onClick={() => setEngineOpen((v) => !v)}
                  aria-expanded={engineOpen}
                  aria-label={`${t(language, "nav.enginePopover")}: ${engineLabel}`}
                  title={t(language, "nav.enginePopover")}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                >
                  <span
                    aria-hidden="true"
                    className={`size-2 shrink-0 rounded-full ${
                      daemonRunning ? "bg-success" : "bg-destructive"
                    }`}
                  />
                  <span className="truncate">{engineLabel}</span>
                  {telemetry?.engine_cpu != null ? (
                    <span className="ml-auto shrink-0 font-mono text-[11.5px] tabular-nums text-faint-foreground">
                      {Math.round(telemetry.engine_cpu * 100)}%
                    </span>
                  ) : null}
                </button>
                {engineOpen ? enginePopover(false) : null}
              </div>

              <div className="flex items-center gap-1">
                <IconButton size="sm" label={themeLabel} onClick={onCycleTheme}>
                  {themeIcon}
                </IconButton>
                <IconButton
                  size="sm"
                  label={t(language, "nav.shortcut")}
                  onClick={onOpenShortcuts}
                >
                  <IconKeyboard size={16} />
                </IconButton>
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
        style={{ width: collapsed ? "var(--rail-w-collapsed)" : "var(--rail-w)" }}
        className="hidden min-[900px]:block shrink-0 border-r border-border"
      >
        {railBody(false)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex min-[900px]:hidden">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-[var(--scrim)]"
            onClick={onCloseMobile}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t(language, "nav.drawer")}
            className="drawer-in relative z-10 w-64 max-w-[80vw] border-r border-border bg-sidebar shadow-[var(--shadow-overlay)]"
          >
            {railBody(true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
