import { useEffect, useRef } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { IconClose, IconKeyboard } from "./ui/Icons";
import { Button, IconButton, Kbd } from "./ui/Primitives";
import { t, type Language, type TranslationKey } from "../i18n";

interface ShortcutsModalProps {
  language: Language;
  open: boolean;
  onClose: () => void;
}

const shortcuts: { keys: string[]; actionKey: TranslationKey }[] = [
  { keys: ["Ctrl / Cmd", "1-5"], actionKey: "sc.a1" },
  { keys: ["Ctrl / Cmd", "Enter"], actionKey: "sc.a2" },
  { keys: ["Ctrl / Cmd", "Right"], actionKey: "sc.a3" },
  { keys: ["Space"], actionKey: "sc.a4" },
  { keys: ["/"], actionKey: "sc.a5" },
  { keys: ["Shift", "Click"], actionKey: "sc.a6" },
  { keys: ["?"], actionKey: "sc.a7" },
  { keys: ["Esc"], actionKey: "sc.a8" },
];

export function ShortcutsModal({ language, open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const columns = [shortcuts.slice(0, 4), shortcuts.slice(4)];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="flex max-h-[calc(100vh-2rem)] w-full max-w-[560px] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface-1 shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-primary-tint text-primary-ink"
            >
              <IconKeyboard size={17} />
            </span>
            <h2
              id="shortcuts-title"
              className="truncate font-display text-[length:var(--text-title)] leading-[var(--lh-title)] font-semibold tracking-[-0.01em] text-foreground"
            >
              {t(language, "sc.title")}
            </h2>
          </div>
          <IconButton
            label={t(language, "sc.close")}
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <IconClose size={16} />
          </IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
            {columns.map((column, columnIndex) => (
              <div key={columnIndex} className="flex flex-col divide-y divide-border">
                {column.map((row) => (
                  <div
                    key={row.actionKey}
                    className="flex items-center justify-between gap-3 py-3 text-[13px]"
                  >
                    <span className="min-w-0 leading-snug text-foreground/90">
                      {t(language, row.actionKey)}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {row.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end border-t border-border px-6 py-4">
          <Button variant="secondary" size="md" onClick={onClose}>
            {t(language, "sc.done")}
          </Button>
        </div>
      </div>
    </div>
  );
}
