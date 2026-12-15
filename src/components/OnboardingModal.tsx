import { useCallback, useEffect, useRef, useState } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { ONBOARDING_STEPS, clampStep, isLastStep, nextStep, prevStep } from "../onboarding";
import { IconClose } from "./ui/Icons";
import { Button, IconButton } from "./ui/Primitives";
import { t, type Language } from "../i18n";

interface OnboardingModalProps {
  language: Language;
  open: boolean;
  onClose: () => void;
  /** Called with the folder the user picked on the folder step. */
  onFolderPicked?: (path: string) => void;
}

export function OnboardingModal({ language, open, onClose, onFolderPicked }: OnboardingModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [step, setStep] = useState(0);

  // `onClose` is a new function on every parent render, and the manager
  // repaints on each telemetry sample (once a second). Keep it in a ref so
  // the effects below never depend on its identity.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useFocusTrap(dialogRef, open);

  // Restart the tour only when it opens. Keying this on `onClose` used to
  // reset the step every second, which made Next look broken.
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Put the cursor on the primary action after each step change.
  useEffect(() => {
    if (!open) return;
    dialogRef.current
      ?.querySelector<HTMLElement>("[data-onboard-primary]")
      ?.focus();
  }, [open, step]);

  const goNext = useCallback(() => {
    setStep((current) => nextStep(current));
  }, []);

  const goBack = useCallback(() => {
    setStep((current) => prevStep(current));
  }, []);

  const chooseFolder = useCallback(async () => {
    try {
      const picked = await openFolderDialog({
        directory: true,
        multiple: false,
        title: t(language, "onboard.chooseFolder"),
      });
      if (typeof picked !== "string" || !picked) return;
      onFolderPicked?.(picked);
      setStep((current) => nextStep(current));
    } catch {
      // Cancelled or the dialog is unavailable: stay on this step.
    }
  }, [language, onFolderPicked]);

  if (!open) return null;

  const current = ONBOARDING_STEPS[clampStep(step)];
  const last = isLastStep(step);
  const showFolderButton = current.id === "pickFolder";
  const stepIndex = clampStep(step);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboard-title"
        aria-describedby="onboard-body"
        className="w-full max-w-[520px] overflow-hidden rounded-[var(--radius-xl)] border border-border bg-surface-1 shadow-[var(--shadow-overlay)]"
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div className="min-w-0">
            <p aria-live="polite" className="text-xs leading-[var(--lh-caption)] text-muted-foreground">
              {t(language, "onboard.step", { n: stepIndex + 1, total: ONBOARDING_STEPS.length })}
            </p>
            <h2
              id="onboard-title"
              className="mt-1.5 font-display text-[20px] leading-[var(--lh-title)] font-semibold tracking-[-0.01em] text-foreground"
            >
              {t(language, current.titleKey)}
            </h2>
          </div>
          <IconButton
            label={t(language, "onboard.skip")}
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <IconClose size={16} />
          </IconButton>
        </div>

        <div className="px-6 pt-4 pb-5">
          <p
            id="onboard-body"
            className="text-sm leading-[var(--lh-body)] text-foreground/90"
          >
            {t(language, current.bodyKey)}
          </p>
          {showFolderButton ? (
            <div className="mt-4">
              <Button variant="secondary" size="md" onClick={() => void chooseFolder()}>
                {t(language, "onboard.chooseFolder")}
              </Button>
            </div>
          ) : null}
          <div className="mt-5 flex items-center gap-1.5" aria-hidden="true">
            {ONBOARDING_STEPS.map((item, index) => (
              <span
                key={item.id}
                className={`h-1.5 rounded-full transition-[width,background-color] duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
                  index === stepIndex
                    ? "w-6 bg-primary"
                    : index < stepIndex
                      ? "w-1.5 bg-muted-foreground"
                      : "w-1.5 bg-border-strong"
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4">
          <Button variant="ghost" size="md" onClick={onClose}>
            {t(language, "onboard.skip")}
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 ? (
              <Button variant="secondary" size="md" onClick={goBack}>
                {t(language, "onboard.back")}
              </Button>
            ) : null}
            {last ? (
              <Button data-onboard-primary variant="primary" size="md" onClick={onClose}>
                {t(language, "onboard.done")}
              </Button>
            ) : (
              <Button data-onboard-primary variant="primary" size="md" onClick={goNext}>
                {t(language, "onboard.next")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
