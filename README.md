<p align="center">
  <img src="docs/images/banner.svg" alt="Furis banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/5456SoDa/Furis-Wallpaper/releases/latest"><img src="https://img.shields.io/github/v/release/5456SoDa/Furis-Wallpaper?style=flat-square&label=release&color=8B5CF6" alt="Latest release" /></a>
  <a href="https://github.com/5456SoDa/Furis-Wallpaper/actions/workflows/binaries.yml"><img src="https://github.com/5456SoDa/Furis-Wallpaper/actions/workflows/binaries.yml/badge.svg?branch=main" alt="Binaries CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License: Apache 2.0" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20Linux-0F172A?style=flat-square" alt="Platform: Windows 10/11 and Linux" />
  <img src="https://img.shields.io/badge/rust-1.85%2B-orange?style=flat-square" alt="Rust 1.85+" />
</p>

<h1 align="center">Furis</h1>

<p align="center">Live wallpapers for Windows and Linux, rendered by a Rust engine.</p>

Furis puts video, GIF, interactive web pages, 2D scenes, Wallpaper Engine `.pkg` archives, and still images behind your desktop icons. A Rust daemon (`furis-daemon`) owns rendering and desktop integration; a Tauri v2 manager (`furis`) controls it from a window or the tray. Everything runs locally, and the two processes talk over a length-prefixed JSON-RPC connection on a local socket or named pipe.

**Latest release:** [github.com/5456SoDa/Furis-Wallpaper/releases/latest](https://github.com/5456SoDa/Furis-Wallpaper/releases/latest)

## Features

### Playback

- Video, animated GIF, interactive HTML web wallpapers, 2D and particle scenes, Wallpaper Engine `.pkg` archives, and still images.
- One wallpaper per monitor, or a single wallpaper broadcast to every display.
- Playlist rotation with a timer, optional shuffle, and an interval in seconds.
- Audio-reactive scenes and web pages, driven by loopback capture of what the machine plays.
- Mouse-reactive wallpapers, with parallax and click forwarding per wallpaper.

### Manager

- English and Thai interface with light and dark themes.
- Library browser with grid and list views, favorites, recents, and drag-and-drop import.
- Display topology view with live telemetry for the engine.
- Built-in playlist editor and Workshop browser.
- Tray controls for mute, pause, playlist, and opening the manager.
- In-app update check and installer download, plus a Safe Mode banner after repeated daemon crashes.

### Power

- Frame caps, a separate battery cap, and a "static on battery" mode for still scenes.
- Automatic pause for fullscreen apps, games, a locked session, or suspend.
- Windows EcoQoS hint while nothing plays.
- A paused video releases its mpv process after a minute, and mpv restarts on its own if it dies.

### Security

- The IPC endpoint accepts only the local user; remote pipe clients are rejected.
- URL imports are HTTPS-only and reject loopback, private, link-local, and rebinding addresses.
- Web wallpapers get a strict Content Security Policy and read assets only through the `iris://` protocol.
- Workshop catalogs are Ed25519-signed, installs are SHA-256 verified, and in-app updates verify the release digest before running the installer.

## Supported formats

| Kind | What Furis accepts |
| --- | --- |
| Still images | PNG, JPEG, WebP, BMP, TIFF, ICO |
| Animated images | GIF |
| Video | MP4, WebM, MKV, MOV, AVI, and other files mpv (Windows) or FFmpeg (Linux) can open |
| Scenes | Wallpaper Engine scene projects and Furis scene packages |
| Wallpaper Engine | `.pkg` archives |
| Web | HTML/CSS/JS projects using the Wallpaper Engine shim (`project.json` entry page) |

## Download

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10/11 (x64) | `Furis_0.4.1_x64-setup.exe` | NSIS installer. Includes `furis.exe`, `furis-daemon.exe`, and the bundled `mpv.exe`, plus a Start menu entry and uninstaller. |
| Linux (x64) | `Furis_0.4.1_amd64.deb` | Debian package. Raw `furis` and `furis-daemon` binaries are attached to the release too. |

Windows builds are not code-signed yet, so SmartScreen may warn on first run. Choose **More info**, then **Run anyway**. Release assets include `SHA256SUMS.txt`; verify downloads before running them. Linux support is experimental outside wlroots and GNOME Wayland; see [docs/platforms.md](docs/platforms.md) and [Guide.md](Guide.md).

## Platform support

| Platform | Desktop presentation | Video and GIF | Interactive web |
| --- | --- | --- | --- |
| Windows 10/11 (x86_64) | Borderless host window reparented onto `WorkerW` / `Progman` | Bundled mpv drawing into the wallpaper window with GPU decode | WebView2 through `wry` |
| Linux, wlroots Wayland (Sway, Hyprland, KDE Plasma) | `zwlr_layer_shell_v1` background layer, paced by `wl_surface.frame` | FFmpeg: VA-API, then NVDEC, then software | WebKitGTK through `wry` |
| Linux, GNOME Wayland | Stills through GSettings; video and GIF through the bundled `iris-wallpaper@iris` Shell extension | FFmpeg piped to the extension surface | WebKitGTK through the extension host |

X11 sessions are not supported because there is no background layer to draw into; stills can still be applied on GNOME. On Windows, mute and volume controls work for video too: muted playback starts mpv with no audio device, and unmuting restarts it once to open one. Audio reactivity for scenes and web wallpapers uses WASAPI loopback on Windows and PipeWire or ALSA capture on Linux; video audio plays through mpv on Windows and `cpal` on Linux.

## Screenshots

| View | View |
| --- | --- |
| **Library**<br/>![Library view](docs/images/studio.png)<br/>Browse local folders, packages, scenes, video, GIFs, and stills. | **Displays and telemetry**<br/>![Displays and telemetry view](docs/images/displays.png)<br/>Monitor layout, live CPU/memory, and per-display controls. |
| **Playlist and rotation**<br/>![Playlist view](docs/images/playlist.png)<br/>Rotate wallpapers on a timer with optional shuffle. | **Settings**<br/>![Settings view](docs/images/settings.png)<br/>Playback defaults, power policy, appearance, and GNOME integration. |
| **Import from URL**<br/>![Import from URL view](docs/images/import-url.png)<br/>Fetch direct HTTPS images and videos into `Pictures/Furis/Imports`. | **Note**<br/>Captured from the 0.4.0 build in dark theme at 1280x800. |

## Architecture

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
    Playlist["playlist rotation timer"]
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

<details>
<summary>Repository layout</summary>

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
  iris-daemon/            furis-daemon binary: IPC server, frame loop, platform backends
src-tauri/                furis binary: Tauri v2 host, tray, daemon supervisor, URL importer, Safe Mode
src/                      React 19 + TypeScript + Tailwind CSS v4 manager frontend
gnome-extension/          Bundled GNOME Shell extension (UUID iris-wallpaper@iris)
docs/                     Architecture, building, IPC, platforms, operations, security, testing
packaging/                Optional systemd user unit (furis-daemon.service)
.github/workflows/        Test job and Linux / Windows release workflows
```

</details>

## Build from source

Prerequisites: Rust 1.85 or newer, Bun 1.x, and the platform libraries listed in [docs/building.md](docs/building.md). On Linux that means GTK 3, WebKitGTK 4.1, Wayland, ALSA, and the FFmpeg development headers; on Windows you need the WebView2 runtime.

```bash
bun install
bun run sidecar        # builds furis-daemon and stages it for Tauri externalBin
bun run mpv            # Windows only: downloads the pinned mpv build into src-tauri/resources/mpv
bun run tauri dev      # runs Vite on :1420 and the furis manager
```

`bun run mpv` also runs automatically before `tauri build` on Windows. Without it, video falls back to a WebView2 page or fails; set `IRIS_MPV` to point the daemon at another `mpv.exe`.

Useful commands:

```bash
cargo build --release -p furis-daemon --bin furis-daemon
bun run tauri build    # production manager and bundles (runs build + sidecar + mpv)
bun run build          # tsc && vite build
bun test               # frontend unit tests
```

On GNOME Wayland, open **Settings > GNOME Shell Wayland integration** in the manager to install the bundled `iris-wallpaper@iris` extension, then log out and back in once.

## Verify

Run these from the repository root:

```bash
cargo fmt --all -- --check
cargo check --workspace --offline
cargo test --offline --lib
cargo test --offline -p furis --lib
bun run build
bun test
```

`cargo test --offline --lib` exercises the engine crates without opening a webview or compositor. `cargo test --offline -p furis --lib` covers the Tauri manager commands, URL importer, Safe Mode, and store tests. `bun test` runs the frontend unit tests. The manager tests and `cargo check --workspace` embed the built frontend, so on a fresh clone run `bun run build` (or `bun run tauri dev`) once first. Pushing a `v*` tag triggers [`.github/workflows/binaries.yml`](.github/workflows/binaries.yml), which runs the suite and publishes the Windows and Linux artifacts.

## Status

Furis is pre-1.0 at version 0.4.1. Windows 10/11 is the primary target. Linux works on wlroots compositors and GNOME Wayland, and other desktops are untested. [CHANGELOG.md](CHANGELOG.md) records what shipped in each release.

## Documentation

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

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Report vulnerabilities privately through [SECURITY.md](SECURITY.md) or the [private advisory form](https://github.com/5456SoDa/Furis-Wallpaper/security/advisories/new); do not open a public issue for a suspected vulnerability. Community standards are in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

Furis is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices. Third-party crate and npm licenses are recorded in `Cargo.lock` and `bun.lock`.

## ภาษาไทย

Furis คือโปรแกรมวอลเปเปอร์มีชีวิตแบบโลคอลสำหรับ Windows 10/11 และ Linux รองรับวิดีโอ, GIF, เว็บอินเทอร์แอกทีฟ, ฉาก 2D/อนุภาค, ไฟล์ `.pkg` ของ Wallpaper Engine และภาพนิ่ง โดยแยกเอนจินเรนเดอร์ (`furis-daemon`) กับตัวจัดการ Tauri (`furis`) ออกจากกัน

ดาวน์โหลดตัวติดตั้งได้ที่ [Releases](https://github.com/5456SoDa/Furis-Wallpaper/releases/latest) (`Furis_0.4.1_x64-setup.exe` สำหรับ Windows และ `Furis_0.4.1_amd64.deb` สำหรับ Linux)

ฟีเจอร์เด่น: อินเทอร์เฟซสองภาษา EN/TH, โหมดประหยัดพลังงาน, หยุดอัตโนมัติเมื่อเล่นเกม/เต็มจอ/ล็อกหรือพักเครื่อง, เพลย์ลิสต์หมุนอัตโนมัติ, นำเข้าจาก URL แบบ HTTPS เท่านั้น, อัปเดตในแอปที่ตรวจ SHA-256 ก่อนติดตั้ง, เวิร์กชอปที่แคตตาล็อกลงลายมือชื่อพร้อมถอนการติดตั้ง, วิดีโอบน Windows เล่นผ่าน mpv ที่มีมาให้พร้อมเสียง และ Safe Mode ที่จำสถานะข้ามการรีสตาร์ต

วิธี build จากซอร์ส: ติดตั้ง Rust 1.85+, Bun และไลบรารีของระบบ แล้วรัน `bun install`, `bun run sidecar`, `bun run tauri dev` (รายละเอียดใน [docs/building.md](docs/building.md)) คู่มือใช้งานบน Linux และ GNOME Wayland อยู่ใน [Guide.md](Guide.md)
