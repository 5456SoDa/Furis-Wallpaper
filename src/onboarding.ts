import type { TranslationKey } from "./i18n";

export interface OnboardingStep {
  id: "welcome" | "pickFolder" | "power" | "mouse";
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
}

/**
 * First-run tour. Kept separate from the component so the step arithmetic
 * can be tested without a browser.
 */
export const ONBOARDING_STEPS: OnboardingStep[] = [
  { id: "welcome", titleKey: "onboard.welcomeTitle", bodyKey: "onboard.welcomeBody" },
  { id: "pickFolder", titleKey: "onboard.pickFolderTitle", bodyKey: "onboard.pickFolderBody" },
  { id: "power", titleKey: "onboard.powerTitle", bodyKey: "onboard.powerBody" },
  { id: "mouse", titleKey: "onboard.mouseTitle", bodyKey: "onboard.mouseBody" },
];

export function stepCount(): number {
  return ONBOARDING_STEPS.length;
}

/** Clamp any number (including NaN) into a real step index. */
export function clampStep(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.min(Math.max(Math.trunc(step), 0), ONBOARDING_STEPS.length - 1);
}

export function nextStep(step: number): number {
  return clampStep(clampStep(step) + 1);
}

export function prevStep(step: number): number {
  return clampStep(clampStep(step) - 1);
}

export function isLastStep(step: number): boolean {
  return clampStep(step) === ONBOARDING_STEPS.length - 1;
}
