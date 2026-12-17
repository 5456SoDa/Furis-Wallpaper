# Changelog

All notable changes to Furis are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Furis uses SemVer.
Entries before 0.3.1 use the project's former Lumora name.

## [Unreleased]

### Added

- The manager's engine telemetry now includes child processes such as the
  embedded mpv, so the CPU and memory readouts cover the whole engine, not
  just the daemon.
- Video slots supervise their mpv process: a dead player is restarted with
  capped backoff (2 s up to 30 s, five attempts) and the slot is marked failed
  after that. A video that stays auto-paused for 60 s drops its mpv process to
  release its decoder and GPU memory, and resumes from the saved position.

### Changed

- Frame pacing wakes at the configured FPS cap instead of spinning while a
  dirty slot waits for its cap. Video slots no longer keep the daemon frame
  loop awake, and battery-static wallpapers stop after their first frame.
- Audio capture and the FFT thread start only for wallpapers with audio
  reactivity enabled. Before, any playing scene started loopback capture.
- Web wallpapers receive pointer updates only when the cursor position or
  buttons change, instead of one script evaluation per frame.
- mpv commands go through a bounded writer thread, so a hung mpv cannot block
  the daemon, and mpv logs at `warn` level instead of info.
- The update download uses connect and read timeouts instead of a single 60 s
  request deadline, so a 400 MiB installer is not cut off on a slow link.
- The daemon client no longer retries a call after a timeout or a protocol
  error, since the request may already have run. The next call reconnects.
- The app icon set, window icon, and UI brand mark now use the Neon Aurora F
  logo.

### Fixed

- `ffprobe` duration probes time out after 5 s instead of pinning a blocking
  thread on a malformed file or a dead network share.
- Autostart path repair works again. Parsing `reg query` output used to return
  early on the key header, so a stale Run entry was never corrected. The
  startup check runs `reg query` without a console window.
- Video deep sleep no longer hangs the daemon or loses the resume position.
  The position query used a duplicate handle of the event pipe while a
  blocking read was pending on it; it now goes through the command writer
  thread, which skips mpv event lines until the command's own reply arrives.
- An auto-paused video no longer restarts a dead mpv only to drop it again.
  Resume restarts it once from the remembered position, and mute or volume
  changes made while the player is in deep sleep apply when it starts.
- Safe Mode now engages when the daemon dies before answering any ping. The
  watchdog counted at most one crash for a daemon that never came up, so it
  respawned it forever.
- The in-app updater can exit the manager after starting the installer. The
  tray `prevent_exit` handler also blocked the updater's programmatic exit, so
  the installer could not replace the running executable.
- Daemon shutdown no longer waits forever for a client that stopped reading
  the reply. The wait is capped at 3 s.
- Scene previews and scene asset reads resolve symlinks and require the result
  to stay inside the scene root.
- Video thumbnail cache writes use a temp file with a `.png` extension and an
  atomic rename, so concurrent workers cannot leave a corrupt cache entry.
- Workshop manifest updates are serialized, so concurrent install, uninstall,
  and listing calls cannot drop entries. Thumbnail batches prune the cache
  once, run four workers, and kill a stuck ffmpeg after 10 s.

### Security

- `.pkg` parsing now caps the total bytes copied across all entries, not only
  each entry range. Overlapping directory entries could otherwise turn a small
  archive into a huge allocation.
- `.tex` decoding now has an aggregate budget across every image and mip, on
  top of the per-mip cap.
- Embedded texture previews use the same capped image decoder as other
  previews (32 MiB, 16384 px), instead of an unbounded decode.
- Release metadata is streamed with a 2 MiB cap, and a failed update removes
  its temporary download directory.
- The Windows pipe security code reads `TOKEN_USER` unaligned instead of
  assuming the byte buffer happens to be aligned.
- The URL importer ignores system proxies, so a proxy cannot bypass the
  DNS address pinning that blocks local-network downloads. A download that
  ends before its declared Content-Length is rejected and removed.
- The startup update check caps the release metadata at 2 MiB, matching the
  installer path, and requires HTTPS.
- Workshop installs write the manifest atomically, and an oversized manifest
  file is ignored instead of read into memory.

## [0.4.1] - 2026-12-17

### Added

- In-app update download. The update banner and Settings > About now have an
  **Update now** action backed by the `install_update` command. It fetches the
  latest GitHub release, requires a newer version, selects the Windows NSIS
  installer (`*_x64-setup.exe` / `*_arm64-setup.exe`) or Linux package
  (`*_amd64.deb` / `*_arm64.deb`), requires the `sha256:` digest GitHub records
  for the asset, downloads over HTTPS (redirects capped and HTTPS-only) into
  the temp directory with a 400 MiB cap while hashing, verifies the SHA-256,
  and only then launches the installer. Windows runs the installer with `/S`
  and exits the manager after a short delay. Linux runs
  `pkexec dpkg -i <package>` and exits when `pkexec` is available, otherwise
  opens the verified `.deb` with `xdg-open` and keeps running. Failure leaves
  Furis open and reports the error in a toast; the release download link is
  still available.
- Signed Workshop catalogs. `workshop_catalog` now fetches a detached Ed25519
  signature from `<catalog-url>.sig` (128 hex characters or 64 raw bytes over
  the exact catalog file bytes) and verifies it before parsing the catalog.
  The public key is 64 hex characters from `FURIS_WORKSHOP_PUBLIC_KEY` at
  runtime or compile time; a missing key, missing signature, or mismatch
  fails closed. `scripts/sign-workshop-catalog.mjs` provides `keygen` and
  `sign <catalog.json> <private-key.pem>` using Node's built-in `node:crypto`
  and writes `<catalog.json>.sig`.
- Workshop uninstall flow. Successful installs are recorded in
  `workshop-installed.json` in the Tauri data directory with id, title, path,
  source URL, SHA-256, and byte size. New `workshop_installed` and
  `workshop_uninstall` commands list tracked items (pruning files removed
  elsewhere) and remove an installed item only when its manifest-tracked path
  resolves inside `Pictures/Furis/Imports`. Reinstalling the same item id
  replaces the old file. The Workshop view lists installed items with an
  Uninstall button, keeps that list available even when no catalog URL is
  configured, and the library toolbar now always exposes the Workshop entry.
- Linux lock and suspend probe. `iris-telemetry::SessionProbe` runs background
  zbus threads that watch logind's session `LockedHint` on the system bus,
  fall back to polling `GetActive` on `org.gnome.ScreenSaver` /
  `org.freedesktop.ScreenSaver` on the session bus when logind is unavailable,
  and track `PrepareForSleep` for suspend/resume. The daemon passes both flags
  into `want_pause` and the web policy, so wallpapers pause while the session
  is locked or the machine sleeps and resume afterward. A missing bus or
  service leaves the flags false; other platforms keep using their native
  probe.

### Changed

- Windows video wallpapers now play through an embedded, bundled `mpv`
  process instead of Media Foundation. `mpv` decodes on the GPU
  (`--hwdec=auto-safe`) and draws directly into the wallpaper window
  (`--vo=gpu-next`, `--gpu-api=d3d11`, `--wid`). Pause, fit, looping, rate,
  mute, and volume go through mpv JSON IPC. Muted playback starts with no
  audio device (`--mute=yes --no-audio`); unmuting restarts the player once,
  so Windows video wallpapers now have working audio. `mpv` runs in a
  kill-on-close job object, and `scripts/prepare-mpv.mjs` (`bun run mpv`)
  downloads and SHA-256-verifies the pinned GPL build plus its license files
  before a Windows bundle. `IRIS_MPV` can point the daemon at another
  `mpv.exe`.
- Removed the FPS cap and battery FPS settings from the manager UI. Video is
  paced by `mpv`; scenes and GIFs only throttle when an IPC client sends a
  cap.
- Mute and volume changes are sent to running wallpapers through `set_audio`;
  unmuting a video or GIF that started with no audio device re-applies it
  once. The manager reloads settings when the tray changes mute.
- Playlist rotation accepts a seconds value with a draft input.
- Scene and web audio capture resumes only when needed; the FFT thread sleeps
  instead of waking every 16 ms while no wallpaper uses audio.
- Windows child processes (`mpv`, `ffmpeg`, `ffprobe`) spawn with
  `CREATE_NO_WINDOW`, so no console windows flash open.
- Rust sources are formatted with `cargo fmt --all`.

### Fixed

- The manager window can be dragged again: `src-tauri/capabilities/default.json`
  now grants `core:window:allow-start-dragging` to the title bar drag handler.
- Scrolling quickly to the bottom of Settings no longer scrolls the whole
  window into a blank page. `html`, `body`, and `#root` are locked to the
  window height with `overflow: hidden` and `overscroll-behavior: none`, the
  app shell is a positioned clipping container so off-screen absolute
  elements cannot extend the document, and the main pane resets its scroll
  position when switching pages. The Settings navigation also gained icons
  and spacing.
- Replaced leftover "Lumora" branding in daemon code, the web video fallback
  page, and `NOTICE`. `NOTICE` now names Furis and includes the GPL notice
  for the bundled mpv build.

## [0.4.0] - 2026-12-16

### Changed

- Redesigned interface (Gallery OS): new design tokens and bilingual type
  system (Anuphan, Bricolage Grotesque, JetBrains Mono), rail + stage shell
  with transport strip, media-first library gallery, catalogue-style
  inspector drawer, monitor wall with meters panel, queue-style playlist,
  indexed flat settings, restyled dialogs and toasts, and plain-language
  EN/TH copy.

## [0.3.1] - 2026-12-15

Security, correctness, and branding release. Package names are now `furis`
(manager, binary `furis`) and `furis-daemon` (daemon, binary `furis-daemon`).

### Fixed (P0/P1)

- Switching between two stills of different resolutions reallocates the RGBA
  texture instead of reusing the old size.
- Image and GIF decoding is capped: still images at 16,384 px per edge and
  256 MiB allocation; GIFs at 600 frames and 512 MiB total; preview and
  thumbnail decoders use the same limits.
- The legacy `settings.json` migration runs only once.
- Manager and daemon share `iris_core::state_dir()`: Windows
  `%LOCALAPPDATA%\iris\state`, Linux `$XDG_STATE_HOME/iris` or
  `~/.local/state/iris`.
- Linux fallback socket moved to `/tmp/iris-<uid>/iris.sock` inside a `0700`
  directory owned by the user. Only `iris` and `iris-<uid>` parent directories
  are tightened to `0700`; foreign owners and symlinks are refused.
- Playlist rotation and `set_audio` now work on Linux as well as Windows, using
  the shared daemon timer in `playlist.rs`. `set_audio` updates the desktop
  background slot config too. Windows video remains silent by design.
- Windows hardware decode is enabled by default with `IRIS_NO_HW_DECODE`, a
  crash attempt marker, and an AMD-only fallback to software decode; decodes
  are no longer upscaled.
- Default library order is `Wallpaper`, `Pictures/Furis`, `Pictures/Lumora`,
  `Pictures/Iris`, `Pictures`; URL imports land in `Pictures/Furis/Imports`.
- Thumbnail cache lives in `<data dir>/thumbs` with SHA-256 path keys, 30-day
  pruning, and `0700` permissions. Video durations are cached by path and mtime
  with a 24-probe cap per library listing.
- Workshop and inspector drawer trap focus, close on Escape, keep install
  errors in the catalog, and validate Workshop arguments as HTTPS-only with a
  64-character hex SHA-256.
- FPS input shows the real validation error; the presets are uncapped, 30, and
  60 fps with an explanatory hint.
- URL imports accept HTTPS only, pin IPv6 hosts, copy media files via
  `create_unique` without following symlinks, and remove partial files on
  failure.
- Safe Mode is persisted through a `safe-mode` marker in the state directory
  across manager restarts.
- Removed dead frontend hooks/settings and fixed inspector accessibility and
  first-run drag-and-drop handling.

### Changed

- Renamed packages and binaries to `furis` and `furis-daemon`; CI artifacts,
  sidecar staging, and installer hooks use the new names, and CI runs
  `bun test`.
- Release link, repository URLs, README, CHANGELOG, documentation, GitHub
  templates, and the GNOME extension metadata now point to Furis
  (`https://github.com/5456SoDa/Furis-Wallpaper`). The extension UUID stays
  `iris-wallpaper@iris` and the Tauri identifier stays `com.ayoubzulfiqar.iris`.
- Added `docs/images/banner.svg` and a 1280×640 `docs/images/social-preview.png`.
- Version bumped to `0.3.1`.

## [0.3.0] - 2026-12-15

Feature release focused on engine efficiency, manager resilience, and the first
Workshop catalog.

### Added

- Workshop Phase 1: catalog view and SHA-256-verified wallpaper install.
- Manager crash watchdog with Safe Mode after 3 daemon crashes in 60 seconds,
  restoring the desktop wallpaper.
- Tray Mute via the `set_audio` IPC method, and drag-and-drop media files into
  the library.
- Video deep sleep after 60 seconds paused (Windows), EcoQoS power hint while
  idle, and `react_to_mouse` / `render_scale` / `battery_static` config fields.

### Changed

- Engine CPU accounting now reports the share of all cores with a warm-up
  window; reduced idle RAM and CPU use (ring 2, decode size, software decode
  default with opt-in hardware and crash marker).
- Manager close destroys the WebView and keeps the daemon running in the tray.
- UI polish: sidebar popovers inside the rail, mute icon and slider, scale
  migration to fill, display scrims, Next requires a 2+ item queue, Settings
  ScrollSpy and auto-save path, library card scrim, playlist padding, and
  "Switch to All" only with 2+ screens.
- Daemon binary renamed to `furis-daemon.exe` with embedded Furis icon and
  version info; version 0.3.0.

## [0.2.0] - 2026-12-13

### Bugs

- The first-run tour works again. Next used to jump back to step 1 about
  a second after every click, because the component reset its step each
  time the manager repainted (once a second for the CPU graph) and the
  close callback changed on every paint. The step now resets only when
  the tour opens.
- The tour has a Back button, keeps the cursor on the main action after
  each step, and reads the step counter to screen readers.
- The folder step has a working "Choose folder" button. Before, it asked
  the user to pick a folder but offered no way to do it.

### Performance

- The Windows frame loop now wakes at the frame cap instead of a fixed
  60 times a second. A 30 fps wallpaper wakes 33 ms apart; uncapped stays
  at 60 Hz; nothing wakes faster than 60 Hz.
- The Linux web timer no longer runs at 60 Hz forever. It drops to 4 Hz
  while no web wallpaper plays.
- The manager polls the engine less when its window is hidden (5 s for
  telemetry, 6 s for status) and paints the CPU graph only when the value
  changes.
- New tool `scripts/measure-usage.ps1` reports real CPU, RAM, thread, and
  GPU use for both processes, so each release can be measured the same
  way.

### UI text

- "Compositor studio" under the logo is now "Live wallpaper".
- The engine section no longer exposes the internal process name. It says
  "Background engine", and its buttons say Start, Stop and Restart engine.
- Removed two tour strings that no screen used, and fixed indentation in
  the string table.

## [0.1.9] - 2026-12-13

Security and robustness patch from a full code audit. No new features, no
daemon/IPC wire changes beyond the frame size guard below.

### Security (P0)

- Web wallpapers can no longer navigate to other local servers: the
  navigation filter now compares the URL origin (scheme + host + port)
  against the wallpaper's own origins, plus the exact origin of this
  daemon's local video server when the project declares one. The old
  blanket `http://127.0.0.1:` allowance is gone.
- The Linux local video server now requires a random per-process token in
  the URL and a loopback `Host` header, sends a Content Security Policy on
  every response, and caps concurrent request threads.
- The Tauri asset protocol scope no longer covers the whole home folder
  (or `/tmp`). It covers Pictures, Video, and the usual wallpaper folders;
  a folder the user picks in the Library is allowed at runtime for that
  folder only (`allow_media_path`, also remembered across restarts).
- URL imports pin the exact DNSCrypt-checked addresses
  (`resolve_to_addrs`) instead of resolving twice, closing the DNS
  rebinding gap. IPv4-mapped IPv6 forms (`::ffff:127.0.0.1`) and the
  100.64.0.0/10 carrier-grade NAT range are now rejected too.

### Fixed (P1)

- `FrameDecoder::push` caps the buffered total at one maximum frame plus
  its header and errors immediately, so a misbehaving peer cannot grow
  the receive buffer without bound before `next_payload` is called.
- Image preview decoding (`inspect_image`, `preview_file`, package
  thumbnails) uses the same capped decoder everywhere: 32 MiB allocation
  and 16384x16384 dimension limits, matching the library thumbnail path.
- Webview profile directories are random, created exclusively with
  owner-only permissions (0700 on Unix), and cleanup refuses to delete
  anything that is not a real directory (no symlink following).
- The wallpaper file protocol serves `Range` requests for files inside
  wallpaper folders and packages (206 slices instead of whole files),
  and fallback/error responses carry the same CSP and CORS headers as
  normal ones.

### Fixed (P2)

- The daemon supervisor spawns at most once per ensure cycle even when a
  stale daemon answers, waits for the old socket to go quiet before
  spawning the replacement, and compares exe paths after canonicalizing
  (8.3 names and symlinks no longer misjudge).
- On Linux, an unreachable GNOME Shell extension check is now treated as
  "not ready" (with a log warning and a clear status message) instead of
  silently assuming it is ready.
- Saved manager settings are validated field by field on load: a value of
  the wrong type or out of range falls back to that field's default.
- The generated video page clamps a non-finite or out-of-range playback
  rate to 1.0 instead of embedding it raw into the page script.
- URL import file creation uses `create_new`, so a pre-planted symlink
  at the destination name can no longer redirect the download.

### Changed (P3)

- GitHub Actions are pinned to commit SHAs (Dependabot keeps them current).
- CI now also runs the `lumora` (manager) library tests and a non-blocking
  `cargo audit` advisory step.

## [0.1.8] - 2026-12-13

### Changed
- UI refresh to the Lumora Design System v3.0 Minimal: flat cards without borders or shadows, 220px sidebar, 52px top bar and now-playing bar, 34px buttons and 38x20px switches.
- The window background now tints faintly (8%, top-left) from the playing wallpaper's real colour (`accent_hex` from the daemon, added in 0.1.7), with the existing tint switch. Web wallpapers keep the chosen accent.
- Detail inspector is now a floating 360px drawer from the right; close with Escape. Import moved from the sidebar into a `+ Add` button in the Library. Added Ctrl+K search focus.
- Settings is two-column with a 180px category list, auto-save indicator, and error toasts that stay until dismissed. Thai text uses 1.65 line height with no italics.
- Onboarding is now 4 steps (Welcome, Pick folder, Save power, Reacts to mouse). Existing users are not shown it again.

No daemon or IPC changes. No Workshop server in this release; that is planned for 0.3.0.



## [0.1.7] - 2026-12-13

### Added

- The manager now checks GitHub for a newer release once a day at startup
  (silent when offline). A new release shows a small bar under the top bar
  and a link on the Settings version line. Turn it off in Settings; GitHub
  sees your IP address when the check runs.
- First-run tour: three short steps (pick a folder, apply the first
  wallpaper, react-to-mouse). Existing users are not shown it again.
- The daemon reports the mean colour of still images, GIFs and video
  frames (`accent_hex`). With "Tint the window with the wallpaper colour"
  on, the window background follows the real wallpaper colour; web
  wallpapers keep your chosen accent colour.

### Fixed

- A web wallpaper whose entry page never loads (or is missing) is now
  reported as `failed` within 10 seconds instead of silent `playing`.
  The bottom bar shows the full message with an "Open log folder" button,
  and a one-time toast fires when a wallpaper turns failed.

## [0.1.6] - 2026-12-13

### Fixed

- Web wallpapers stayed blank on Windows: the navigation filter only
  accepted the raw `iris://wallpaper/` URL, but wry presents the custom
  scheme to WebView2 through the `http://iris.wallpaper/` workaround.
  The initial navigation was therefore cancelled and the view stayed on
  `about:blank`, so the page never loaded and never received pointer
  events. The filter now accepts both forms (and rejects look-alike
  hosts such as `http://iris.wallpaper.evil.com/`). Page-load and
  navigation outcomes are logged so a blank wallpaper is diagnosable
  from the daemon log.

> **Warning: do not download v0.1.5.** This release has a bug: web wallpapers stay blank on Windows. Use [v0.1.6](https://github.com/5456SoDa/iris-rust-power-window-11/releases/tag/v0.1.6) instead.

## [0.1.5] - 2026-12-13

### Added

- WebM, VP9 and AV1 video files that Windows Media Foundation cannot open
  now play through WebView2: native decode failure falls back to a
  generated page that seeks with proper byte ranges (206/416). When the
  codec extension is missing, the wallpaper and Settings name the free
  Microsoft VP9 Video Extensions
  (<https://apps.microsoft.com/detail/9n4d0msmp0pt>) and AV1 Video
  Extensions (<https://apps.microsoft.com/detail/9mvzqvxjbq9v>).
- The installer now installs the Microsoft Edge WebView2 Runtime when it
  is missing (`downloadBootstrapper`, silent); machines that already have
  it skip the download.
- On Windows the daemon reads the system cursor itself
  (`GetCursorPos` + button state) and forwards movement and clicks to
  wallpapers that opt in, without the manager window being open. The
  "Let wallpapers react to the mouse" switch in Settings controls it.
- Aurora design refresh: neutral colour tokens, Segoe UI Variable, Lucide
  icons for the five main pages, and a "Tint the window with the
  wallpaper colour" switch (UI only). Fresh installs default to a 60 fps
  cap; closing the manager window now quits the manager (the wallpaper
  keeps playing in the daemon).

### Changed

- The daemon binary is renamed `iris-daemon` -> `lumora-daemon`
  everywhere (sidecar, autostart value still `LumoraDaemon`, systemd unit
  `lumora-daemon.service`). `identifier` and the state folder
  (`%LOCALAPPDATA%\iris`) are unchanged. Old `iris-daemon.exe` processes
  are stopped on upgrade/uninstall so they never linger.
- Daemon idle loop sleeps until the next frame (~500 ms idle, 16 ms only
  while presenting) and the telemetry sampler runs every 1 s, so an idle
  or still-image daemon stays well under 1% CPU. Playing video still
  costs what decoding costs on the machine; see `docs/testing.md`.


## [0.1.4] - 2026-12-12

### Added

- Wallpaper playback now pauses automatically on screen lock and on
  suspend on Windows, regardless of the fullscreen-pause settings, and
  resumes after wake with the media clock rebased (no jump by the slept
  duration). Web wallpapers get the same hard pause.
- Fullscreen detection also covers occlusion on Windows: several visible
  windows that together hide the desktop pause playback like a fullscreen
  window does.
- The previous Windows desktop picture is saved before the first apply
  and restored when the wallpaper is cleared, when the daemon shuts down,
  and when Lumora is uninstalled (but not on upgrade).

### Security

- Web wallpapers served from `iris://wallpaper` now carry a strict
  Content Security Policy: default `none`, scripts/styles/media only from
  the wallpaper's own files, and no network connections. A page that tries
  to fetch `https:` URLs or load `file:` assets is blocked by the webview.

### Fixed

- Video wallpapers (MP4 and other Media Foundation formats) failed to start on
  Windows with `open \\?\C:\...: The system cannot find the path specified.
  (0x80070003)`. The daemon passes a canonical path, which starts with the
  extended-length prefix `\\?\`, and the decoder built its `file://` URL from
  that prefix. Media Foundation cannot read it. The prefix is now removed, and
  spaces and non-ASCII bytes are percent-encoded.
- The clip length showed as unknown: the duration was read from the video
  stream instead of the media source.
- Video decode on Windows now uses the GPU hardware decoder when the
  machine has one (DXVA via a D3D11 device manager). Previously the
  reader silently fell back to software decoding and used several CPU
  cores for 4K clips. The fps cap now also paces the decoder thread,
  and the presenter skips redraws when no new frame is due.
- The wallpaper stayed frozen after a fullscreen game returned to the
  desktop when the Lumora window was open. The occlusion check counted the
  Lumora window itself as a covering window, so playback stayed paused. The
  check now skips Lumora's own window. A slot lost during a display-mode
  change is also recreated within a second instead of staying gone.
- The uninstaller skipped its own cleanup, so the previous desktop picture
  was not restored and `%LOCALAPPDATA%\iris\state` stayed on disk. The
  check meant to protect another Lumora install also matched the install
  being removed. It now compares the install folder, so a normal uninstall
  restores the picture and removes the state and the staged video cache.

## [0.1.3] - 2026-12-11

### Fixed

- The target name in Thai stayed English: buttons, toasts, and the inspector
  said "All displays" and "Display 1" inside the Thai interface. They now use
  Thai labels ("ทุกจอ", "จอหลัก", "จอ 1").
- Settings showed the GNOME Shell extension section on Windows, and the install
  button wrote a GNOME extension into `%USERPROFILE%\.local\share` there. The
  section is now Linux + GNOME only, and the install command refuses other
  platforms.
- The URL importer checked the first link and the final link, but the HTTP
  client followed redirects itself, so a redirect to a local address was still
  requested. It now follows each hop itself and rejects a host that resolves to
  a loopback, private, or link-local address before the request.
- Imports went to `Wallpaper/Imports` on some machines and
  `Pictures/Iris` on others, while the UI named one folder. They now always go
  to `Pictures/Lumora/Imports`, and the UI names that folder.
- The default library lookup looked for `Pictures/Iris` only. It now prefers
  `Pictures/Lumora` and keeps `Pictures/Iris` as a fallback.
- The download request identified itself as `Iris/0.1`. It now uses the real
  product name and version.

### Changed

- The `Settings` footer shows `v0.1.3` in both languages.

### Upgrade from 0.1.2

Install `Lumora_0.1.3_x64-setup.exe` over the existing copy. The wizard keeps
the current wallpaper, settings, favorites, playlist, and sign-in entry. You do
not need to uninstall 0.1.2 first.

## [0.1.2] - 2026-12-11

### Added

- The app version is shown at the bottom of Settings, in both English and Thai.
- This changelog file. The release workflow now publishes it as the release notes.
- The test job builds the frontend, so a TypeScript error fails CI before a tag ships.

### Fixed

- `README.md` named the download files `iris_0.1.1_*`. The real files are
  `Lumora_0.1.2_x64-setup.exe` and `Lumora_0.1.2_amd64.deb`.
- Documentation said Windows video and GIF play in WebView2. They decode with
  Media Foundation and the `image` GIF decoder, then draw through wgpu.
  Corrected in `README.md`, `llms.txt`, `docs/architecture.md`,
  `docs/building.md`, `docs/formats.md`, `docs/platforms.md`, and
  `docs/operations.md`.
- Repository links in `llms.txt`, the issue templates, `SECURITY.md`,
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and the GNOME extension metadata
  pointed to the old repository.
- The release workflow compared the tag with `Cargo.toml` only. It now also
  checks `package.json` and `src-tauri/tauri.conf.json`.

### Upgrade from 0.1.1

Install `Lumora_0.1.2_x64-setup.exe` over the existing copy. The wizard keeps
the current wallpaper, settings, favorites, playlist, and sign-in entry. You do
not need to uninstall 0.1.1 first.

## [0.1.1] - 2026-12-10

### Added

- Full Thai user interface. Every page and toast switches between English and
  Thai from Settings.
- Aurora icon set from `Neon Aurora Wave Icon.png`.
- `LICENSE` and `NOTICE` ship with the installer.
- The installer backs up `active-wallpaper.json` before the old uninstaller
  runs, then restores it when the install finishes.

### Changed

- Product name changed from Iris to Lumora. The installer identifier and the
  state folder stay the same, so an upgrade replaces the old copy in place.
- Autostart entry renamed from `IrisDaemon` to `LumoraDaemon` and points at
  `%LOCALAPPDATA%\Lumora\iris-daemon.exe`. The old value is removed.
- Windows video and GIF moved from WebView2 to Media Foundation with wgpu. Each
  monitor owns its own decoder.
- The playlist timer moved into the daemon, so rotation continues while the
  manager window is closed.

### Fixed

- A `$1` prefix appeared in front of the "All displays" label.
- The reinstall page now also finds a previous `iris` install and offers to run
  its uninstaller.

## [0.1.0] - 2026-12-09

- First tagged build.

---

Release notes and tags: <https://github.com/5456SoDa/Furis-Wallpaper/releases>
