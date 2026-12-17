import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import { t, type Language } from "../i18n";
import { FurisMark } from "./ui/Icons";

/**
 * Custom title bar for the frameless transparent window.
 * Drag with data-tauri-drag-region; min/max/close use Lucide at
 * stroke-width 1.5. Hidden in a plain browser preview.
 */
export function TitleBar({ language }: { language: Language }) {
  const [maximized, setMaximized] = useState(false);
  const [available] = useState(() => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window);

  useEffect(() => {
    if (!available) return;
    const win = getCurrentWindow();
    let disposed = false;
    void win.isMaximized().then((v) => { if (!disposed) setMaximized(v); }).catch(() => {});
    const unlisten = win.onResized(async () => {
      try { setMaximized(await win.isMaximized()); } catch { /* ignore */ }
    });
    return () => {
      disposed = true;
      void unlisten.then((fn) => fn());
    };
  }, [available]);

  if (!available) return null;
  const win = getCurrentWindow();

  const startDrag = (event: ReactMouseEvent) => {
    // Only the left drag area initiates a window move; buttons keep their own handlers.
    if (event.button !== 0) return;
    void win.startDragging().catch(() => {});
  };

  const btn =
    "flex h-8 w-10 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground";

  return (
    <div
      data-tauri-drag-region
      className="flex h-10 shrink-0 items-center justify-between select-none"
      role="banner"
      aria-label="Furis"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 pr-2 pl-3" data-tauri-drag-region onMouseDown={startDrag}>
        <FurisMark size={18} className="pointer-events-none shrink-0" />
        <span className="pointer-events-none truncate font-display text-[13px] leading-none font-semibold tracking-[-0.01em] text-foreground">
          Furis
        </span>
        <span aria-hidden="true" className="pointer-events-none h-3 w-px shrink-0 bg-border" />
        <span className="pointer-events-none hidden truncate text-xs text-muted-foreground sm:inline">
          {t(language, "nav.studio")}
        </span>
      </div>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          aria-label={t(language, "win.minimize")}
          title={t(language, "win.minimize")}
          className={btn}
          onClick={() => void win.minimize().catch(() => {})}
        >
          <Minus size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label={maximized ? t(language, "win.restore") : t(language, "win.maximize")}
          title={maximized ? t(language, "win.restore") : t(language, "win.maximize")}
          className={btn}
          onClick={() => void win.toggleMaximize().catch(() => {})}
        >
          <Square size={13} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label={t(language, "win.close")}
          title={t(language, "win.close")}
          className={`${btn} hover:bg-[#D92B2B] hover:text-white`}
          onClick={() => void win.close().catch(() => {})}
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
