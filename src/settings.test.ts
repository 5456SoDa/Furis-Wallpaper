import { describe, expect, test } from "bun:test";
import { defaultAccentHex, defaultSettings, finishFor, finishPatch, sanitizeSettings } from "./settings";

describe("sanitizeSettings", () => {
  test("valid values pass through", () => {
    const next = sanitizeSettings({
      language: "th",
      theme: "dark",
      volume: 0.25,
      rate: 2,
      muted: true,
      fpsCap: "30",
      libraryPath: "/somewhere",
      favorites: [{ path: "/a", kind: "video", title: "A" }],
    });
    expect(next.language).toBe("th");
    expect(next.theme).toBe("dark");
    expect(next.volume).toBe(0.25);
    expect(next.rate).toBe(2);
    expect(next.muted).toBe(true);
    expect(next.fpsCap).toBe("30");
    expect(next.libraryPath).toBe("/somewhere");
    expect(next.favorites).toHaveLength(1);
  });

  test("wrong types fall back per field, good fields survive", () => {
    const next = sanitizeSettings({
      language: 42,
      theme: "neon",
      volume: "loud",
      rate: -3,
      muted: "yes",
      looping: 1,
      renderScale: 9,
      fpsCap: 60,
      scale: "huge",
      libraryPath: 7,
      accentColor: "red",
      gpuPreference: "warp",
      libraryViewMode: "tiles",
      playlistMinutes: 0,
      playlistSeconds: "soon",
      favorites: "none",
      recent: [{ path: 1 }, null, { path: "/ok", kind: "image" }],
      sidebarCollapsed: "no",
      onboardingSeen: "maybe",
    });
    expect(next.language).toBe(defaultSettings.language);
    expect(next.theme).toBe(defaultSettings.theme);
    expect(next.volume).toBe(defaultSettings.volume);
    expect(next.rate).toBe(defaultSettings.rate);
    expect(next.muted).toBe(defaultSettings.muted);
    expect(next.looping).toBe(defaultSettings.looping);
    expect(next.renderScale).toBe(defaultSettings.renderScale);
    expect(next.fpsCap).toBe(defaultSettings.fpsCap);
    expect(next.scale).toBe(defaultSettings.scale);
    expect(next.libraryPath).toBe(defaultSettings.libraryPath);
    expect(next.accentColor).toBe("");
    expect(next.gpuPreference).toBe("auto");
    expect(next.libraryViewMode).toBe("grid");
    expect(next.playlistMinutes).toBe(defaultSettings.playlistMinutes);
    expect(next.playlistSeconds).toBe(defaultSettings.playlistMinutes * 60);
    expect(next.favorites).toEqual([]);
    expect(next.recent).toHaveLength(1);
    expect(next.sidebarCollapsed).toBe(defaultSettings.sidebarCollapsed);
    // Corrupt seen-flag counts as already seen (existing-user rule).
    expect(next.onboardingSeen).toBe(true);
  });

  test("non-objects become defaults", () => {
    for (const bad of [null, undefined, 3, "x", [1, 2]]) {
      const next = sanitizeSettings(bad);
      expect(next.language).toBe(defaultSettings.language);
      expect(next.onboardingSeen).toBe(true);
    }
  });

  test("NaN and Infinity numbers are rejected", () => {
    const next = sanitizeSettings({ volume: NaN, rate: Infinity, renderScale: -Infinity });
    expect(next.volume).toBe(defaultSettings.volume);
    expect(next.rate).toBe(defaultSettings.rate);
    expect(next.renderScale).toBe(defaultSettings.renderScale);
  });
});

describe("window finish", () => {
  test("window finish maps to acrylic and opacity", () => {
    expect(finishFor({ acrylic: false, glassOpacity: 0.8 })).toBe("solid");
    expect(finishFor({ acrylic: true, glassOpacity: 0.62 })).toBe("frosted");
    expect(finishFor({ acrylic: true, glassOpacity: 0.85 })).toBe("acrylic");
    expect(finishPatch("solid")).toEqual({ acrylic: false, glassOpacity: 0.8 });
    expect(finishPatch("frosted")).toEqual({ acrylic: true, glassOpacity: 0.62 });
    expect(finishPatch("acrylic")).toEqual({ acrylic: true, glassOpacity: 0.85 });
  });
});

test("default accent matches the Furis preset per theme", () => {
  expect(defaultAccentHex(true)).toBe("#8C90FF");
  expect(defaultAccentHex(false)).toBe("#5558E0");
});
