import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { contrastRatio, defaultAccentHex } from "./settings";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
const lightMatch = css.match(/^:root\s*\{([^}]*)\}/m);
const darkMatch = css.match(/\.dark\s*,\s*:root\[data-theme="dark"\]\s*\{([^}]*)\}/);
if (!lightMatch) throw new Error("missing :root token block");
if (!darkMatch) throw new Error("missing dark token block");

const token = (text: string, name: string) => {
  const match = text.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`missing hex token --${name}`);
  return match[1]!;
};

const REQUIRED = ["background","surface-1","surface-2","surface-3","surface-4","foreground","muted-foreground","faint-foreground","primary","primary-foreground","primary-ink","success","warning","destructive"];

describe.each([["light", lightMatch[1]!], ["dark", darkMatch[1]!]] as const)("%s theme contrast", (_name, tokens) => {
  test("defines every required hex token", () => {
    for (const name of REQUIRED) expect(token(tokens, name)).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
  test("foreground reads at 7:1 on background and surface-2", () => {
    expect(contrastRatio(token(tokens, "foreground"), token(tokens, "background"))).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(token(tokens, "foreground"), token(tokens, "surface-2"))).toBeGreaterThanOrEqual(7);
  });
  test("secondary and accent text read at 4.5:1", () => {
    expect(contrastRatio(token(tokens, "muted-foreground"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "primary-ink"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "primary-foreground"), token(tokens, "primary"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "destructive"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
  });
  test("status tones read at 4.5:1 on every surface", () => {
    for (const tone of ["success", "warning", "destructive"]) {
      for (const surface of ["surface-1", "surface-2", "surface-3"]) {
        expect(contrastRatio(token(tokens, tone), token(tokens, surface))).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio(token(tokens, "foreground"), token(tokens, "surface-3"))).toBeGreaterThanOrEqual(4.5);
  });
  test("default accent token matches the picker default", () => {
    expect(token(tokens, "primary")).toBe(defaultAccentHex(_name === "dark"));
  });
});
