// Put the pinned mpv Windows build where Tauri bundles it:
// `src-tauri/resources/mpv/`. The daemon starts `mpv.exe` from
// `<install>/resources/mpv/mpv.exe` to play video wallpapers.
//
// Runs from `bun run mpv`, which `beforeBuildCommand` calls before every
// `tauri build`. Other platforms skip this: they use FFmpeg instead.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "src-tauri", "resources", "mpv");
const RELEASE = "20261210";
const ASSET = "mpv-x86_64-20261210-git-afd386480c.7z";
const SHA256 = "f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a";
const URL = `https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/${RELEASE}/${ASSET}`;
const FILES = ["mpv.exe", "d3dcompiler_43.dll"];
const LICENSES = ["LICENSE.GPL", "Copyright"];

if (process.platform !== "win32") {
  console.log("prepare-mpv: not Windows, skipping mpv bundle");
  process.exit(0);
}

if (FILES.every((name) => existsSync(join(target, name)))) {
  console.log(`prepare-mpv: ${target} already has mpv.exe`);
  process.exit(0);
}

const work = mkdtempSync(join(tmpdir(), "furis-mpv-"));
try {
  const archive = join(work, ASSET);
  console.log(`prepare-mpv: downloading ${ASSET}`);
  const response = await fetch(URL);
  if (!response.ok) {
    throw new Error(`download failed: HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== SHA256) {
    throw new Error(`sha256 mismatch for ${ASSET}: got ${digest}`);
  }
  writeFileSync(archive, bytes);

  // bsdtar in System32 reads 7z archives.
  const tar = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  execFileSync(tar, ["-xf", archive, "-C", work, ...FILES], { stdio: "inherit" });

  mkdirSync(target, { recursive: true });
  for (const name of FILES) {
    copyFileSync(join(work, name), join(target, name));
  }

  // mpv is GPL software: ship its notice and licence beside the binary.
  for (const name of LICENSES) {
    const url = `https://raw.githubusercontent.com/mpv-player/mpv/v0.42.0/${name}`;
    const res = await fetch(url);
    if (res.ok) {
      writeFileSync(join(target, name), Buffer.from(await res.arrayBuffer()));
    } else {
      console.warn(`prepare-mpv: could not fetch ${name} (HTTP ${res.status})`);
    }
  }
  console.log(`prepare-mpv: wrote ${target}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
