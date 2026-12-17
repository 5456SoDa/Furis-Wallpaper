<p align="center">
  <img src="docs/images/banner.svg" alt="Furis banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/5456SoDa/Furis-Wallpaper/releases/latest"><img src="https://img.shields.io/github/v/release/5456SoDa/Furis-Wallpaper?style=flat-square&label=release&color=8B5CF6" alt="Latest release" /></a>
  <a href="https://github.com/5456SoDa/Furis-Wallpaper/actions/workflows/binaries.yml"><img src="https://github.com/5456SoDa/Furis-Wallpaper/actions/workflows/binaries.yml/badge.svg?branch=main" alt="Binaries CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License: Apache 2.0" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2011%20%7C%20Linux-0F172A?style=flat-square" alt="Platform: Windows 11 | Linux" />
  <img src="https://img.shields.io/badge/rust-1.85%2B-orange?style=flat-square" alt="Rust 1.85+" />
</p>

# Furis

Furis is a local live wallpaper engine for Windows 11 and Linux that renders video, GIF, web, scene, Wallpaper Engine `.pkg`, and still-image wallpapers behind your desktop icons. It separates rendering into a Rust/wgpu daemon (`furis-daemon`) and a Tauri v2 manager (`furis`) that talk over local JSON-RPC.

**Latest release:** [github.com/5456SoDa/Furis-Wallpaper/releases/latest](https://github.com/5456SoDa/Furis-Wallpaper/releases/latest)

## ✨ Highlights

- **Multi-format playback** — video, animated GIF, interactive HTML/web wallpapers, 2D/particle scenes, Wallpaper Engine `.pkg` archives you already own, and still images (PNG, JPEG, WebP, BMP, TIFF, ICO).
- **Two-process engine** — `furis-daemon` owns wgpu 23 rendering, decoding, desktop integration, and audio capture; the Tauri v2 manager is a thin IPC client that can close its window and stay in the tray while the daemon keeps running.
- **Native desktop integration** — Windows `WorkerW` / `Progman` host window with DPI and Explorer-restart recovery, Wayland `zwlr_layer_shell_v1` layers on wlroots compositors, and a bundled GNOME Shell extension for GNOME Wayland.
- **Bilingual desktop UI** — English and Thai interface with light/dark themes, library grid/list views, multi-monitor topology, live telemetry, and a built-in playlist editor.
- **Power-aware playback** — battery-aware frame limits for scenes and GIFs, automatic pause for fullscreen apps, games, and a locked or sleeping session, and Windows EcoQoS hints.
- **Local-first privacy** — no telemetry uploads, loopback-only IPC with owner-restricted endpoints, HTTPS-only URL imports with private-IP and DNS-rebinding protection, and signed Workshop catalogs with SHA-256-verified installs and one-click uninstall.
- **Verified in-app updates** — the manager checks GitHub releases once a day and can download, SHA-256-verify, and start the installer for a newer release.

## 📸 Screenshots

| View | View |
| --- | --- |
| **Library**<br/>![Library view](docs/images/studio.png)<br/>Browse local folders, packages, scenes, video, GIFs, and stills. | **Displays & telemetry**<br/>![Displays and telemetry view](docs/images/displays.png)<br/>Monitor layout, live CPU/memory, and per-display controls. |
| **Playlist & rotation**<br/>![Playlist view](docs/images/playlist.png)<br/>Rotate wallpapers on a timer with optional shuffle. | **Settings**<br/>![Settings view](docs/images/settings.png)<br/>Playback defaults, power policy, appearance, and GNOME integration. |
| **Import from URL**<br/>![Import from URL view](docs/images/import-url.png)<br/>Fetch direct HTTPS images and videos into `Pictures/Furis/Imports`. | **Note**<br/>Captured from the 0.4.0 build in dark theme at 1280×800. |

## 🚀 Download

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10 / 11 (x64) | `Furis_0.4.1_x64-setup.exe` | NSIS installer. Installs `furis.exe`, `furis-daemon.exe`, and the bundled `mpv.exe`, adds a Start menu entry and an uninstaller. |
| Linux (x64) | `Furis_0.4.1_amd64.deb` | Debian package. Raw `furis` and `furis-daemon` binaries are also attached to the release. |

Windows builds are not code-signed yet, so SmartScreen may warn on first run. Choose **More info → Run anyway**. Release assets include `SHA256SUMS.txt`; verify downloads before running them. Linux builds are experimental outside wlroots and GNOME Wayland — see [docs/platforms.md](docs/platforms.md) and [Guide.md](Guide.md).

## 🧩 Platform support

| Platform | Desktop presentation | Video & GIF | Interactive web | Audio |
| --- | --- | --- | --- | --- |
| **Linux — wlroots Wayland** (KDE Plasma, Hyprland, Sway) | Native `zwlr_layer_shell_v1` background layer, paced by `wl_surface.frame` | FFmpeg: VA-API, then NVDEC, then software | WebKitGTK via `wry` | PipeWire / ALSA capture for scenes; video audio via `cpal` |
| **Linux — GNOME Wayland** | Stills via GSettings `picture-uri`; video and GIF via the bundled `iris-wallpaper@iris` extension | FFmpeg piped to the Shell extension surface | WebKitGTK via the extension host | PipeWire / ALSA capture for scenes; video audio via `cpal` |
| **Windows 10 / 11 (x86_64)** | Borderless host window reparented onto `WorkerW` / `Progman` | Embedded `mpv` process drawing into the wallpaper window with GPU decode (`--hwdec=auto-safe`); `image` GIF decoder | WebView2 via `wry` | WASAPI loopback for scene/web reactivity; video audio through `mpv` |

X11 sessions are not supported because there is no background layer to draw into; stills can still be applied on GNOME. On Windows, mute and volume controls (`set_audio`) and playlist rotation work for video too: muted playback launches `mpv` with no audio device, and unmuting restarts it once to open one.

## 🏗 Architecture

```mermaid
flowchart LR
  subgraph Manager["Manager process (furis)"]
    UI["React 19 UI"]
    Tauri["Tauri v2 commands, tray, supervisor"]
    UI --> Tauri
  end

  Tauri <-->|"length-prefixed JSON-RPC 2.0<br/>Unix socket / Windows named pipe"| Daemon

  subgraph Daemon["Daemon process (furis-daemon)"]
    IPC["IPC server + frame loop"]
    Playlist["playlist.rs rotation timer"]
    Policy["Fullscreen / battery / FPS policy"]
    Loader["Loader + decode limits"]
    IPC --> Playlist
    IPC --> Policy
    IPC --> Loader
  end

  Loader --> Render["wgpu 23 + WGSL shaders"]
  Loader --> Video["FFmpeg (Linux) / embedded mpv (Windows)"]
  Loader --> Web["wry webview + iris:// protocol"]
  Loader --> Scene["Scene runtime + FFT audio"]
  IPC --> Telemetry["CPU / RAM / network / battery / fullscreen"]
  IPC --> Backends["WorkerW / layer-shell / GNOME extension"]
```

```text
crates/
  iris-core/              JSON-RPC framing, config, state dir, playlist helpers
  iris-pkg/               .pkg archives, .tex mipmaps, scene.json / project.json
  iris-render/            wgpu 23 surfaces, pipelines, WGSL shaders
  iris-backend-wayland/   wlroots layer-shell output lifecycle
  iris-backend-windows/   WorkerW injection, monitor enumeration, WASAPI loopback, EcoQoS
  iris-video/             FFmpeg video on Linux; embedded mpv video and GIF on Windows
  iris-scene/             2D / particle / shader scene runtime and FFT analyzer
  iris-telemetry/         CPU, memory, network, battery, fullscreen/game probes
  iris-web/               wry webview lifecycle, iris:// assets, JS telemetry bridge
  iris-daemon/            furis-daemon binary: IPC server, frame loop, playlist.rs, platform backends
src-tauri/                furis binary: Tauri v2 host, tray, daemon supervisor, URL importer, Safe Mode
src/                      React 19 + TypeScript + Tailwind CSS v4 manager frontend
gnome-extension/          Bundled GNOME Shell extension (UUID iris-wallpaper@iris)
docs/                     Architecture, building, IPC, platforms, operations, security, testing
packaging/                Optional systemd user unit (furis-daemon.service)
.github/workflows/        Test job and Linux / Windows release binary workflows
```

## 🛠 Build from source

Prerequisites: Rust 1.85 or newer, Bun 1.x, and the platform libraries listed in [docs/building.md](docs/building.md) (GTK 3, WebKitGTK 4.1, Wayland, ALSA, FFmpeg development headers on Linux; WebView2 runtime on Windows).

```bash
bun install
bun run sidecar        # builds furis-daemon and stages it for Tauri externalBin
bun run mpv            # Windows only: downloads the pinned mpv build into src-tauri/resources/mpv
bun run tauri dev      # runs Vite on :1420 and the furis manager
```

`bun run mpv` runs automatically before `tauri build` on Windows. Without it, video falls back to a WebView2 page (or fails); set `IRIS_MPV` to point the daemon at another `mpv.exe`.

Useful commands:

```bash
cargo build --release -p furis-daemon --bin furis-daemon
bun run tauri build    # production manager + bundles (runs `bun run build && bun run sidecar`)
bun run build          # tsc && vite build
```

On GNOME Wayland, open **Settings → GNOME Shell Wayland integration** in the manager to install the bundled `iris-wallpaper@iris` extension, then log out and back in once.

## ✅ Verification

Run these from the repository root:

```bash
cargo fmt --all -- --check
cargo test --offline --lib
cargo test --offline -p furis --lib
cargo check --workspace --offline
bun run build
bun test
```

`cargo test --offline --lib` exercises the engine crates without opening a webview or compositor. `cargo test --offline -p furis --lib` covers the Tauri manager commands, URL importer, Safe Mode, and store tests. `bun test` runs the frontend unit tests (`src/*.test.ts`). The manager commands and `cargo check --workspace` embed the built frontend, so on a fresh clone run `bun run build` (or `bun run tauri dev`) once before those two commands. Pushing a `v*` tag triggers [`.github/workflows/binaries.yml`](.github/workflows/binaries.yml), which runs the test suite (engine tests, manager tests, and `bun test`) and publishes the Windows and Linux artifacts.

## 🗺 Roadmap

- [x] Persistent Safe Mode across manager restarts (0.3.1)
- [x] Auto-update (0.4.1)
- [x] Workshop catalog signing and uninstall flow (0.4.1)
- [x] Linux lock / suspend probe (0.4.1)
- [x] Fresh screenshots from the current UI (0.4.0)

## 📚 Documentation

| Document | Purpose |
| --- | --- |
| [Guide.md](Guide.md) | End-to-end Linux install, GNOME extension, systemd unit, and troubleshooting |
| [docs/architecture.md](docs/architecture.md) | Process boundary, crate map, frame path, uniforms, failure isolation |
| [docs/building.md](docs/building.md) | Toolchains, Linux libraries, release builds, and cross-checks |
| [docs/operations.md](docs/operations.md) | Endpoints, logs, apply outcomes, power policy, recovery, capacity limits |
| [docs/platforms.md](docs/platforms.md) | Linux Wayland / GNOME versus Windows desktop placement |
| [docs/formats.md](docs/formats.md) | Detection and loading rules for images, packages, scenes, video, GIF, web |
| [docs/ipc.md](docs/ipc.md) | JSON-RPC 2.0 methods, parameters, validation, and compatibility |
| [docs/security-model.md](docs/security-model.md) | Trust boundaries, IPC permissions, URL import, sandboxing |
| [docs/testing.md](docs/testing.md) | Test strategy, required commands, and coverage gaps |
| [CHANGELOG.md](CHANGELOG.md) | Release history and notable changes |

## 🤝 Contributing & Security

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Report vulnerabilities privately through [SECURITY.md](SECURITY.md) or the [private advisory form](https://github.com/5456SoDa/Furis-Wallpaper/security/advisories/new); do not open a public issue for a suspected vulnerability. Community standards are in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## 📄 License

Furis is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices. Third-party crate and npm licenses are recorded in `Cargo.lock` and `bun.lock`.

## 🇹🇭 ภาษาไทย

Furis คือโปรแกรมวอลเปเปอร์มีชีวิตแบบโลคอลสำหรับ Windows 11 และ Linux รองรับวิดีโอ, GIF, เว็บอินเทอร์แอกทีฟ, ฉาก 2D/อนุภาค, ไฟล์ `.pkg` ของ Wallpaper Engine และภาพนิ่ง โดยแยกเอนจินเรนเดอร์ (`furis-daemon`) กับตัวจัดการ Tauri (`furis`) ออกจากกัน
ดาวน์โหลดตัวติดตั้งได้ที่ [Releases](https://github.com/5456SoDa/Furis-Wallpaper/releases/latest) (`Furis_0.4.1_x64-setup.exe` สำหรับ Windows และ `Furis_0.4.1_amd64.deb` สำหรับ Linux)
ฟีเจอร์เด่น: อินเทอร์เฟซสองภาษา EN/TH, โหมดประหยัดพลังงาน, หยุดอัตโนมัติเมื่อเล่นเกม/เต็มจอ/ล็อกหรือพักเครื่อง, เพลย์ลิสต์หมุนอัตโนมัติ, นำเข้าจาก URL แบบ HTTPS เท่านั้น, อัปเดตในแอปที่ตรวจ SHA-256 ก่อนติดตั้ง, เวิร์กชอปที่แคตตาล็อกลงลายมือชื่อพร้อมถอนการติดตั้ง, วิดีโอบน Windows เล่นผ่าน mpv ที่มีมาให้พร้อมเสียง และ Safe Mode ที่จำสถานะข้ามการรีสตาร์ต
วิธี build จากซอร์ส: ติดตั้ง Rust 1.85+, Bun และไลบรารีของระบบ แล้วรัน `bun install`, `bun run sidecar`, `bun run tauri dev` (รายละเอียดใน [docs/building.md](docs/building.md))
คู่มือใช้งานบน Linux และ GNOME Wayland อยู่ใน [Guide.md](Guide.md)
