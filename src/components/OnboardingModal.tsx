import { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { IconClose } from "./ui/Icons";
import { Button } from "./ui/Primitives";
import { t, type Language, type TranslationKey } from "../i18n";

interface OnboardingModalProps {
  language: Language;
  open: boolean;
  onClose: () => void;
}

const STEPS: { titleKey: TranslationKey; bodyKey: TranslationKey }[] = [
  { titleKey: "onboard.welcomeTitle", bodyKey: "onboard.welcomeBody" },
  { titleKey: "onboard.pickFolderTitle", bodyKey: "onboard.pickFolderBody" },
  { titleKey: "onboard.powerTitle", bodyKey: "onboard.powerBody" },
  { titleKey: "onboard.mouseTitle", bodyKey: "onboard.mouseBody" },
];

export function OnboardingModal({ language, open, onClose }: OnboardingModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, open);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const current = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboard-title"
        className="glass-overlay w-full max-w-md rounded-[12px] shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-center justify-between px-5 py-4">
          <h2 id="onboard-title" className="text-base font-semibold text-foreground">
            {t(language, current.titleKey)}
          </h2>
          <button
            type="button"
            aria-label={t(language, "onboard.skip")}
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <IconClose size={16} />
          </button>
        </div>
        <div className="px-5 py-4">
          <p className="text-sm leading-relaxed text-foreground/90">
            {t(language, current.bodyKey)}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            {t(language, "onboard.step", { n: step + 1, total: STEPS.length })}
          </p>
          <div className="mt-2 flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span
                key={s.titleKey}
                className={`h-1.5 rounded-full ${i === step ? "w-6 bg-primary" : "w-1.5 bg-border-strong"}`}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t(language, "onboard.skip")}
          </Button>
          {last ? (
            <Button variant="primary" size="sm" onClick={onClose}>
              {t(language, "onboard.done")}
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setStep(step + 1)}>
              {t(language, "onboard.next")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
