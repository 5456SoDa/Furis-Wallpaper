import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import { t, type Language } from "../i18n";

/**
 * Custom title bar for the frameless transparent window.
 * Drag with data-tauri-drag-region; min/max/close use Lucide at
 * stroke-width 1.5 (spek v2.0). Hidden in a plain browser preview.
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

  const btn =
    "flex size-11 shrink-0 items-center justify-center text-foreground/70 transition-colors hover:bg-white/10 hover:text-foreground";

  return (
    <div
      data-tauri-drag-region
      className="flex h-11 shrink-0 items-stretch justify-between select-none"
      role="banner"
      aria-label="Furis"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 pr-2 pl-3" data-tauri-drag-region>
        <img src="/icon-128.png" alt="" width={18} height={18} className="pointer-events-none rounded" />
        <span className="pointer-events-none truncate text-xs font-semibold tracking-wide text-foreground">
          Furis
        </span>
        <span className="pointer-events-none hidden text-xs text-muted-foreground sm:inline">
          · {t(language, "nav.studio")}
        </span>
      </div>
      <div className="flex shrink-0 items-stretch">
        <button
          type="button"
          aria-label={t(language, "win.minimize")}
          className={btn}
          onClick={() => void win.minimize().catch(() => {})}
        >
          <Minus size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label={maximized ? t(language, "win.restore") : t(language, "win.maximize")}
          className={btn}
          onClick={() => void win.toggleMaximize().catch(() => {})}
        >
          <Square size={13} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label={t(language, "win.close")}
          className={`${btn} hover:bg-[#d92b2b] hover:text-white`}
          onClick={() => void win.hide().catch(() => {})}
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
