import { useEffect, useState } from "react";
import { IconUpload } from "./ui/Icons";
import { t, type Language } from "../i18n";

interface DropOverlayProps {
  language: Language;
  onDropPaths: (paths: string[]) => void;
}

export function DropOverlay({ language, onDropPaths }: DropOverlayProps) {
  const [hovering, setHovering] = useState(false);

  useEffect(() => {
    let stopped = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWebview } = await import("@tauri-apps/api/webview");
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type === "enter") setHovering(true);
          if (event.payload.type === "leave") setHovering(false);
          if (event.payload.type === "drop") {
            setHovering(false);
            if (event.payload.paths.length > 0) {
              onDropPaths(event.payload.paths);
            }
          }
        });
        if (stopped) stop();
        else unlisten = stop;
      } catch {
        // Vite browser preview has no native Tauri drag-drop bridge.
      }
    })();

    return () => {
      stopped = true;
      unlisten?.();
    };
  }, [onDropPaths]);

  if (!hovering) return null;

  return (
    <div
      aria-live="assertive"
      className="pointer-events-none fixed inset-0 z-50 bg-scrim"
    >
      <div className="absolute inset-4 flex items-center justify-center rounded-[var(--radius-xl)] border-2 border-dashed border-primary px-6">
        <div className="flex flex-col items-center rounded-[var(--radius-xl)] border border-border bg-surface-1 px-10 py-8 text-center shadow-[var(--shadow-overlay)]">
          <div className="flex size-14 items-center justify-center rounded-[var(--radius-lg)] bg-primary-tint text-primary-ink">
            <IconUpload size={24} />
          </div>
          <h2 className="mt-4 font-display text-[22px] leading-[var(--lh-title)] font-semibold tracking-[-0.01em] text-foreground">
            {t(language, "drop.title")}
          </h2>
          <p className="mt-1.5 max-w-md text-[13px] leading-[var(--lh-small)] text-muted-foreground">
            {t(language, "drop.hint")}
          </p>
        </div>
      </div>
    </div>
  );
}
