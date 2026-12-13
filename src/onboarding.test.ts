import { describe, expect, test } from "bun:test";
import {
  ONBOARDING_STEPS,
  clampStep,
  isLastStep,
  nextStep,
  prevStep,
  stepCount,
} from "./onboarding";

describe("onboarding steps", () => {
  test("the tour has four steps and ends on the mouse step", () => {
    expect(stepCount()).toBe(4);
    expect(ONBOARDING_STEPS.map((step) => step.id)).toEqual([
      "welcome",
      "pickFolder",
      "power",
      "mouse",
    ]);
    expect(isLastStep(3)).toBe(true);
    expect(isLastStep(0)).toBe(false);
  });

  test("next walks forward and stops at the last step", () => {
    expect(nextStep(0)).toBe(1);
    expect(nextStep(1)).toBe(2);
    expect(nextStep(2)).toBe(3);
    expect(nextStep(3)).toBe(3);
  });

  test("back walks back and stops at the first step", () => {
    expect(prevStep(3)).toBe(2);
    expect(prevStep(1)).toBe(0);
    expect(prevStep(0)).toBe(0);
  });

  test("odd values are clamped, not dropped", () => {
    expect(clampStep(-5)).toBe(0);
    expect(clampStep(99)).toBe(3);
    expect(clampStep(Number.NaN)).toBe(0);
    expect(clampStep(1.9)).toBe(1);
    expect(nextStep(Number.NaN)).toBe(1);
  });
});
