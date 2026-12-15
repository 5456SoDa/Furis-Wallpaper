import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./i18n.ts", import.meta.url), "utf8");
const keysOf = (start: string, end: string) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  const body = source.slice(from, to);
  return [...body.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]!);
};
const en = keysOf("const en = {", "\n} as const;");
const th = keysOf("const th: Record<TranslationKey, string> = {", "\n};");

describe("i18n dictionaries", () => {
  test("en and th have the same keys", () => {
    expect(th.length).toBeGreaterThan(400);
    expect([...th].sort()).toEqual([...en].sort());
  });
  test("no empty strings and matching placeholders", () => {
    for (const key of en) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const occurrences = [...source.matchAll(new RegExp(`"${escaped}":\\s*"([^"]*)"`, "g"))].map((m) => m[1]!);
      expect(occurrences.length).toBe(2);
      expect(occurrences[0]!.trim().length).toBeGreaterThan(0);
      expect(occurrences[1]!.trim().length).toBeGreaterThan(0);
      const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
      expect(vars(occurrences[0]!)).toBe(vars(occurrences[1]!));
    }
  });
});
