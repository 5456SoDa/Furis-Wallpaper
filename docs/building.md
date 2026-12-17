# Building

Furis builds as a Cargo workspace plus a Bun frontend. The engine and the
manager are separate commands.

## Toolchain

| Tool | Version used by this tree |
| --- | --- |
| Rust | Workspace `rust-version` is 1.85. `wry` 0.57 also requires 1.85. Use stable 1.85 or newer. |
| Cargo | Ships with that toolchain. |
| Bun | Required (1.x) for the manager frontend, `bun run build`, and `bun test`. `package.json` pins the script names. |
| C compiler / libclang | Required when `iris-video` rebuilds its FFmpeg bindings on Linux. |

Check the compiler:

```bash
rustc --version
bun --version
```

Add the Windows GNU target when you will cross-check:

```bash
rustup target add x86_64-pc-windows-gnu
```

## Linux packages

Package names differ by distribution. The libraries the crates look up are:

| Library | Why |
| --- | --- |
| GTK 3 and WebKit2GTK 4.1 | `wry` on Linux, and the Tauri shell |
| Wayland client and protocols | `iris-backend-wayland` |
| ALSA (`libasound`) | Scene audio capture |
| FFmpeg (`libavcodec`, `libavformat`, `libavutil`, `libswscale`) | `iris-video` |
| Vulkan loader or a GL driver | `wgpu` on Linux uses Vulkan or GL |
| `pkg-config`, a C toolchain, libclang | Native builds and bindgen |

On Fedora the usual set is `gtk3-devel`, `webkit2gtk4.1-devel`,
`wayland-devel`, `alsa-lib-devel`, `clang`, and the FFmpeg development
packages. On Debian and Ubuntu the usual set is `libgtk-3-dev`,
`libwebkit2gtk-4.1-dev`, `libwayland-dev`, `libasound2-dev`, `libclang-dev`,
and `pkg-config`.

If the distro FFmpeg package has libraries and no `.pc` files, unpack headers
into `.sysdeps/` at the repo root. `.cargo/config.toml` adds
`.sysdeps/pkgconfig` to `PKG_CONFIG_PATH`. That directory is gitignored. A
missing directory does not fail the build.

When bindgen runs for `iris-video` and cannot find libclang:

```bash
LIBCLANG_PATH=/usr/lib64 cargo check -p iris-video
```

Adjust the directory to wherever `libclang.so` lives.

## Windows

The supported check target in this tree is `x86_64-pc-windows-gnu`. A native
Windows build of the manager needs the
[WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) runtime.
The daemon presents with Win32. Still images, scenes, and GIF use wgpu. Video
plays through an embedded `mpv.exe` that draws directly into each wallpaper
window with D3D11 (`--vo=gpu-next`, `--gpu-api=d3d11`, `--hwdec=auto-safe`);
`bun run mpv` downloads and SHA-256-verifies the pinned GPL build and stages
its license files under `src-tauri/resources/mpv/` before a Windows bundle.
GIF uses the `image` decoder. A web wallpaper still opens WebView2, and that
window is reparented onto the WorkerW behind the desktop icons. FFmpeg decode
stays Linux-only.

## Release binaries

`.github/workflows/binaries.yml` builds the manager (`furis`) and `furis-daemon` for the
two platforms that have a wallpaper backend:

| Runner | Binaries |
| --- | --- |
| `ubuntu-24.04` | `furis`, `furis-daemon`, and a `.deb` |
| `windows-latest` | `furis.exe`, `furis-daemon.exe`, and an NSIS installer |

The workflow runs when a `v*` tag is pushed, and when someone starts it by
hand. A tag also publishes those files on the GitHub release. macOS is not
built. This version has no wallpaper backend there.

The Linux job installs GTK 3, WebKit2GTK 4.1, Wayland, ALSA, and FFmpeg from
Ubuntu packages, so it does not need `.sysdeps/`. The Windows job uses the
MSVC toolchain on the GitHub runner. That is the binary users run. The
`x86_64-pc-windows-gnu` target remains the local cross-check.

## Frontend

From the repository root:

```bash
bun install
bun run build
```

`bun run build` is `tsc && vite build`. The Tauri `beforeBuildCommand` runs the
same script plus `bun run sidecar`, which builds `furis-daemon` and stages it
where `bundle.externalBin` expects it, and `bun run mpv`, which downloads the
pinned `mpv` build and license files into `src-tauri/resources/mpv/` for a
Windows bundle (it skips other platforms). Dev mode is `bun run tauri dev`,
which starts Vite on port 1420 and then the manager; build the sidecar once
with `bun run sidecar` if the daemon is not already on `PATH`, and run
`bun run mpv` once on Windows before building a bundle.

Frontend unit tests:

```bash
bun test
```

## Workshop catalog signing

The Workshop page is enabled at build time with
`VITE_WORKSHOP_CATALOG_URL=https://.../catalog.json`. The catalog must be
signed with Ed25519, and Furis must know the public key. Set
`FURIS_WORKSHOP_PUBLIC_KEY` to 64 hex characters (32 raw Ed25519 public key
bytes). A runtime environment variable overrides the value captured at compile
time with `option_env!("FURIS_WORKSHOP_PUBLIC_KEY")`.

Generate a keypair and sign a catalog with Node (no extra packages):

```bash
node scripts/sign-workshop-catalog.mjs keygen
node scripts/sign-workshop-catalog.mjs sign catalog.json private-key.pem
```

`keygen` prints the PKCS#8 private key PEM (keep it secret) and the public key
hex. `sign` reads `catalog.json` as raw bytes and writes `catalog.json.sig`
containing 128 lowercase hex characters over exactly those bytes. Upload both
files next to each other: the manager fetches `<catalog-url>` and
`<catalog-url>.sig` with redirects disabled, rejects a missing key or bad
signature, and only then parses the JSON. Re-sign whenever the catalog bytes
change.

## Release digests for in-app updates

In-app updates use the GitHub Releases API `digest` field (for example
`sha256:...`) on each release asset. GitHub fills that field for uploaded
assets; if a release asset has no digest, the manager refuses to download it.
The update picks `Furis_<version>_x64-setup.exe` (or `_arm64-setup.exe`) on
Windows and `Furis_<version>_amd64.deb` (or `_arm64.deb`) on Linux, and only
considers releases whose tag is newer than the running build. No extra
configuration is required.

## Engine

Debug build and the library tests:

```bash
cargo test --offline --lib
cargo test --offline -p furis --lib
```

`cargo test --offline --lib` covers the engine crates. `cargo test --offline -p furis --lib`
covers the Tauri manager commands and client. The first build on a machine
needs the network. Drop `--offline` once, then use it.

Release daemon binary:

```bash
cargo build --release -p furis-daemon --bin furis-daemon
```

The binary is `target/release/furis-daemon`.

Release manager:

```bash
bun run tauri build
```

## Checks that must pass

Run them one at a time.

```bash
cargo fmt --all -- --check
cargo test --offline --lib
cargo test --offline -p furis --lib
cargo check --workspace --offline
cargo check --workspace --target x86_64-pc-windows-gnu --offline
bun run build
bun test
```

Do not pass `--edition` to `cargo fmt`. The workspace already sets it, and a
second `--edition` makes rustfmt exit with "given more than once".

`cargo test -p furis --lib` and `cargo check --workspace` embed the frontend
through `tauri::generate_context!`, which requires `dist/` to exist. On a fresh
clone run `bun run build` first; CI does the same before running the tests.

`cargo check --workspace` includes `src-tauri`. On Linux that links WebKitGTK.
On the Windows GNU target it links WebView2 bindings instead.

## Cross-check notes

- `cargo check --offline` fails if a crate is not in the local registry.
  Retry that one command without `--offline`, then return to offline.
- Default features of the Linux daemon are Wayland, video, and scene audio.
  Those target dependencies are empty on the Windows check.
- `src-tauri` uses Rust edition 2024. The workspace crates use 2021.
- The Linux lock/suspend probe in `iris-telemetry` uses `zbus` under
  `[target.'cfg(target_os = "linux")'.dependencies]`. It can be type-checked
  from Windows or macOS after `rustup target add x86_64-unknown-linux-gnu`:

  ```bash
  cargo check -p iris-telemetry --target x86_64-unknown-linux-gnu --offline
  ```
