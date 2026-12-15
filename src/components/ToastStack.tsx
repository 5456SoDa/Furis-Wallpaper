import type { ToastItem } from "../store";
import { IconAlert, IconCheckCircle, IconClose } from "./ui/Icons";
import { IconButton } from "./ui/Primitives";
import { t, type Language } from "../i18n";

interface ToastStackProps {
  language: Language;
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

const toneStrip: Record<ToastItem["tone"], string> = {
  info: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-destructive",
};

function toneIcon(tone: ToastItem["tone"]) {
  if (tone === "success") {
    return <IconCheckCircle size={16} className="mt-0.5 shrink-0 text-success" />;
  }
  if (tone === "error") {
    return <IconAlert size={16} className="mt-0.5 shrink-0 text-destructive" />;
  }
  if (tone === "warning") {
    return <IconAlert size={16} className="mt-0.5 shrink-0 text-warning" />;
  }
  return <IconCheckCircle size={16} className="mt-0.5 shrink-0 text-primary-ink" />;
}

export function ToastStack({ language, toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label={t(language, "toast.notifications")}
      className="pointer-events-none fixed right-4 bottom-[calc(var(--nowplaying-h)+16px)] z-50 flex w-[320px] max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className="pointer-events-auto relative flex items-start justify-between gap-2.5 overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-2 py-2.5 pr-1.5 pl-3.5 shadow-[var(--shadow-overlay)]"
        >
          <span
            aria-hidden="true"
            className={`absolute inset-y-0 left-0 w-[3px] ${toneStrip[toast.tone]}`}
          />
          <div className="flex min-w-0 items-start gap-2.5">
            {toneIcon(toast.tone)}
            <div className="min-w-0">
              <p className="text-[13.5px] leading-snug font-medium text-foreground">{toast.title}</p>
              {toast.detail ? (
                <p className="mt-0.5 text-xs leading-[var(--lh-caption)] break-words text-muted-foreground">
                  {toast.detail}
                </p>
              ) : null}
            </div>
          </div>
          <IconButton
            label={t(language, "toast.dismiss", { title: toast.title })}
            variant="ghost"
            size="sm"
            onClick={() => onDismiss(toast.id)}
            className="-mt-1 -mr-0.5"
          >
            <IconClose size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
