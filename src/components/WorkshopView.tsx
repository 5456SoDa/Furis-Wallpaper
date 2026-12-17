import { useCallback, useEffect, useRef, useState } from "react";
import {
  errorText,
  workshopCatalog,
  workshopInstall,
  workshopInstalled,
  workshopUninstall,
  type InstalledWorkshopItem,
  type WorkshopCatalogItem,
} from "../api";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { t, type Language } from "../i18n";
import { Button, IconButton } from "./ui/Primitives";
import { IconClose, IconRefresh } from "./ui/Icons";

/** Static catalog URL from the build environment (for example an R2 public link). */
const CATALOG_URL: string = String(import.meta.env.VITE_WORKSHOP_CATALOG_URL ?? "").trim();

interface WorkshopViewProps {
  language: Language;
  onClose: () => void;
  onInstalled: (path: string) => void;
  onUninstalled?: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function WorkshopView({
  language,
  onClose,
  onInstalled,
  onUninstalled,
}: WorkshopViewProps) {
  const [items, setItems] = useState<WorkshopCatalogItem[] | null>(null);
  const [installed, setInstalled] = useState<InstalledWorkshopItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uninstallBusy, setUninstallBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const loadInstalled = useCallback(async () => {
    try {
      setInstalled(await workshopInstalled());
    } catch {
      // Keep the previous list when the bridge is not ready yet.
    }
  }, []);

  const load = useCallback(async () => {
    setNotice(null);
    if (!CATALOG_URL) return;
    setItems(null);
    setError(null);
    setActionError(null);
    try {
      const catalog = await workshopCatalog(CATALOG_URL);
      setItems(Array.isArray(catalog.items) ? catalog.items : []);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void loadInstalled();
    void load();
  }, [load, loadInstalled]);

  async function install(item: WorkshopCatalogItem) {
    const id = item.id || item.url;
    setBusyId(id);
    setNotice(null);
    setActionError(null);
    try {
      const media = await workshopInstall(item.url, item.sha256, item.id, item.title);
      setNotice(t(language, "workshop.installed", { title: item.title || item.url }));
      void loadInstalled();
      onInstalled(media.path);
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function uninstall(item: InstalledWorkshopItem) {
    setUninstallBusy(item.path);
    setNotice(null);
    setActionError(null);
    try {
      await workshopUninstall(item.path);
      setInstalled((prev) => prev.filter((row) => row.path !== item.path));
      setNotice(t(language, "workshop.uninstalled", { title: item.title || item.url }));
      onUninstalled?.();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setUninstallBusy(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-scrim p-4 pt-10 sm:p-6 sm:pt-14"
      role="dialog"
      aria-modal="true"
      aria-label={t(language, "workshop.title")}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[78vh] w-full max-w-[880px] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface-1 shadow-[var(--shadow-overlay)]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="truncate font-display text-[length:var(--text-title)] leading-[var(--lh-title)] font-semibold tracking-[-0.01em] text-foreground">
              {t(language, "workshop.title")}
            </h2>
            <p className="mt-1 text-xs leading-[var(--lh-caption)] text-muted-foreground">
              {t(language, "workshop.subtitle")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton
              label={t(language, "workshop.reload")}
              variant="ghost"
              size="sm"
              disabled={!CATALOG_URL}
              onClick={() => void load()}
            >
              <IconRefresh size={16} />
            </IconButton>
            <IconButton
              label={t(language, "workshop.close")}
              variant="ghost"
              size="sm"
              onClick={onClose}
            >
              <IconClose size={16} />
            </IconButton>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {installed.length > 0 ? (
            <section className="mb-5 rounded-[var(--radius-md)] border border-border bg-surface-2/60 p-3 sm:p-4">
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {t(language, "workshop.installedTitle")}
              </h3>
              <ul className="space-y-2">
                {installed.map((item) => (
                  <li
                    key={item.path}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-surface-1 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {item.title || item.url}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {item.path}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={uninstallBusy !== null}
                      onClick={() => void uninstall(item)}
                    >
                      {uninstallBusy === item.path
                        ? t(language, "workshop.uninstalling")
                        : t(language, "workshop.uninstall")}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!CATALOG_URL ? (
            <p className="rounded-[var(--radius-md)] border border-border bg-surface-2 px-5 py-8 text-center text-[13px] leading-relaxed text-muted-foreground">
              {t(language, "workshop.notConfigured")}
            </p>
          ) : error ? (
            <p
              role="alert"
              className="rounded-[var(--radius-md)] border border-destructive/30 bg-destructive-tint px-4 py-3 text-[13px] leading-relaxed text-destructive"
            >
              {t(language, "workshop.error")}: {error}
            </p>
          ) : items === null ? (
            <p className="py-10 text-center text-[13px] text-muted-foreground">
              {t(language, "workshop.loading")}
            </p>
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-muted-foreground">
              {t(language, "workshop.empty")}
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {items.map((item) => {
                const id = item.id || item.url;
                const busy = busyId === id;
                return (
                  <li
                    key={id}
                    className="flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-1"
                  >
                    <div className="aspect-[16/10] w-full overflow-hidden bg-surface-2">
                      {item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt={item.title || ""}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-4">
                      <p
                        className="truncate text-[14.5px] leading-snug font-semibold text-foreground"
                        title={item.title || item.url}
                      >
                        {item.title || item.url}
                      </p>
                      <p className="text-xs leading-[var(--lh-caption)] text-muted-foreground">
                        {item.author ? t(language, "workshop.by", { author: item.author }) : ""}
                        {item.bytes ? ` · ${formatBytes(item.bytes)}` : ""}
                      </p>
                      <Button
                        className="mt-3 self-start"
                        variant="primary"
                        size="md"
                        disabled={busyId !== null || uninstallBusy !== null}
                        onClick={() => void install(item)}
                      >
                        {busy ? t(language, "workshop.installing") : t(language, "workshop.install")}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {notice ? (
            <p role="status" className="mt-3 text-xs text-success">
              {notice}
            </p>
          ) : null}
          {actionError ? (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {actionError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
