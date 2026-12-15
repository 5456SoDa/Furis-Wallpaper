import { describe, expect, test } from "bun:test";
import { parseOptionalFps } from "./fps";

describe("parseOptionalFps", () => {
  test("empty means uncapped", () => {
    expect(parseOptionalFps("")).toEqual({ ok: true, value: null });
    expect(parseOptionalFps("  ")).toEqual({ ok: true, value: null });
  });
  test("accepts integers 1..=1000", () => {
    expect(parseOptionalFps("60")).toEqual({ ok: true, value: 60 });
    expect(parseOptionalFps("1")).toEqual({ ok: true, value: 1 });
    expect(parseOptionalFps("1000")).toEqual({ ok: true, value: 1000 });
  });
  test("rejects zero, out of range, fractions, and text", () => {
    for (const bad of ["0", "1001", "60.5", "abc", "-5", "1e3"]) {
      expect(parseOptionalFps(bad).ok).toBe(false);
    }
  });
});
