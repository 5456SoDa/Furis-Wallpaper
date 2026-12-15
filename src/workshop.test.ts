import { describe, expect, test } from "bun:test";
import { parentDir } from "./workshop";

describe("parentDir", () => {
  test("handles unix and windows separators", () => {
    expect(parentDir("/home/a/Pictures/Furis/Imports/clip.mp4")).toBe("/home/a/Pictures/Furis/Imports");
    expect(parentDir("C:\\Users\\a\\Pictures\\Furis\\Imports\\clip.mp4")).toBe("C:\\Users\\a\\Pictures\\Furis\\Imports");
    expect(parentDir("C:/Users/a/Pictures/clip.mp4")).toBe("C:/Users/a/Pictures");
  });
  test("root paths stay put", () => {
    expect(parentDir("/clip.mp4")).toBe("/");
    expect(parentDir("clip.mp4")).toBe("");
  });
});
