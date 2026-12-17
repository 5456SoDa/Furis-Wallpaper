# Security model

Furis runs as the desktop user. It is not a sandbox for untrusted people. It is
a boundary around wallpaper files and around the IPC socket.

Report holes through [SECURITY.md](../SECURITY.md). This page describes the
design the code implements today.

## Trust

| Actor | Trusted to |
| --- | --- |
| The desktop user | Choose wallpaper files, start the daemon, and connect to their own endpoint |
| Wallpaper bytes | Be decoded or, for web wallpapers, executed inside the webview |
| Other local users | Nothing. They must not be able to speak IPC or read another user's wallpaper root through the protocol |
| The compositor and GPU driver | Place windows and execute shaders. A hostile driver is outside this model |

A web wallpaper is allowed to run its own JavaScript. That is the feature.
It is not allowed to make the asset protocol read arbitrary files.

## Files

`iris-pkg` rejects archive paths that are absolute, contain a drive prefix, or
contain `.` or `..` segments.

`iris-web` resolves `iris://wallpaper/...` against a canonical wallpaper root:

- Percent-decoding happens before the segment check.
- `..`, NULs, and drive prefixes are rejected with HTTP 403.
- The candidate is canonicalized. A symlink that lands outside the root is 403.
- A missing file is 404.
- Responses carry `Access-Control-Allow-Origin: iris://wallpaper` (the page's
  own origin) plus the strict Content Security Policy. Error responses carry
  the same headers.

Package web wallpapers are served from archive entries after the same relative
path check. They do not use `canonicalize`, because the bytes are already in
memory.

The daemon's still-image loader uses the same relative-path rule for scene
files and refuses to treat a symlink directory as a scene root
(`symlink_metadata` must be a real directory).

## IPC

On Linux the socket lives in `$XDG_RUNTIME_DIR/iris/iris.sock` when
`XDG_RUNTIME_DIR` is set, otherwise in the private per-user fallback
`/tmp/iris-$UID/iris.sock`. The daemon creates the `iris` and `iris-<uid>`
parent directories with mode `0700`, refuses a parent that is a symlink or
owned by another user, and sets the socket to `0600`; other parent
directories keep their existing permissions. The current release does not add
an authentication cookie. Anyone who can connect to the socket can pause
wallpapers or shut the daemon down. On a multi-user machine the `0700` parent
and socket permissions keep other accounts out.

The Windows pipe name cannot include separators. Characters outside
`[A-Za-z0-9_-]` are dropped before the `\\.\pipe\iris-ipc-` prefix is applied.

The Windows pipe is created with an explicit descriptor. SYSTEM,
Administrators, and the signed-in user keep full control. Other accounts get
nothing. The user entry uses the real SID from the process token, so the rule
holds for domain and local accounts. This lets a manager started without
elevation reach a daemon that runs elevated, which is what makes an upgrade
remove an old elevated daemon. It does not widen access beyond one account.

Frames larger than 16 MiB are rejected from the length prefix. JSON parse
errors become protocol errors. They do not panic the server.

## Process

`iris-core`, `iris-daemon`, and `iris-render` forbid unsafe code. Win32,
Wayland handles, FFmpeg, and the webview HWND live in the crates that already
contain those FFIs. Each `unsafe` block documents the pointer it uses.

The manager does not receive wallpaper pixels over IPC except a small preview
the command builder resizes for the library. Full wallpaper bytes stay in the
daemon.

The thumbnail cache lives in `<data dir>/thumbs` (`%LOCALAPPDATA%\iris\thumbs`
on Windows; `$XDG_DATA_HOME/iris/thumbs` or `$HOME/iris/thumbs` elsewhere),
is created with mode `0700` on Unix, keys entries by the SHA-256 of the media
path, prunes entries older than 30 days, and decodes with the capped image
limits.

Webview hardware acceleration failures are logged and retried in software.
They are not surfaced as a crash. Environment variables used for that retry
(`WEBKIT_DISABLE_COMPOSITING_MODE`, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`)
are process-wide after the first failure.

## URL imports and Workshop installs

The URL importer accepts `https://` links only. It rejects embedded
credentials, `localhost`, `.local` names, and loopback, private, carrier-grade
NAT (`100.64.0.0/10`), and IPv4-mapped IPv6 addresses. The validated host is
resolved once and the request is pinned to the checked addresses
(`resolve_to_addrs`), closing DNS-rebinding gaps. Downloads are capped at
512 MiB, restricted to supported media extensions, written under
`Pictures/Furis/Imports` with unique non-following file creation, and partial
files are removed on failure.

Workshop installs validate that the download URL is HTTPS and that the
SHA-256 argument is 64 hex characters before fetching, and verify the
downloaded bytes against that digest before extracting or installing. Catalog
items without a valid SHA-256 are rejected.

The Workshop catalog itself must be signed. `workshop_catalog` fetches the
catalog over HTTPS with redirects disabled, then fetches `<catalog-url>.sig`
and verifies a detached Ed25519 signature over the exact raw catalog bytes
before parsing the JSON. The signature is 128 hex characters (or 64 raw bytes)
and is checked against the key in `FURIS_WORKSHOP_PUBLIC_KEY` (64 hex
characters, read at runtime or captured at compile time). There is no
unsigned mode: if no key is configured, the `.sig` file is missing, or the
catalog bytes changed, the catalog is rejected. Private keys stay off the
machine; `scripts/sign-workshop-catalog.mjs` is an operator tool.

Installed Workshop items are tracked in `workshop-installed.json` in the Tauri
data directory (`%LOCALAPPDATA%\iris` on Windows, `$XDG_DATA_HOME/iris` or
`$HOME/iris` on Linux). `workshop_uninstall` accepts only a path present in
that manifest and refuses any path whose parent does not resolve to the
canonical `Pictures/Furis/Imports` directory. The manifest is local state: a
hand-edited entry pointing elsewhere cannot make Furis delete a file outside
the imports folder, and untracked files are never removed.

## Updates

`install_update` contacts the GitHub releases API, accepts only a newer version
tag, and chooses the installer asset for the host platform. The release asset
must carry a valid `sha256:` digest in the GitHub API response; missing or
malformed digests are an error. The download URL and every redirect must be
HTTPS, the client follows at most five redirects, the body is capped at
400 MiB, and the SHA-256 is computed while streaming into a temp file. A
mismatch deletes the file and never starts it. Only a verified file is handed
to the platform installer: the NSIS installer with `/S` on Windows (the
manager exits after starting it), or `pkexec dpkg -i` on Linux (falling back
to `xdg-open` without exiting). The GitHub release API still reveals the
user's IP address to GitHub, as noted in Settings.

## Data leaving the machine

The daemon does not phone home. A web wallpaper page cannot fetch network
URLs: its CSP allows only `iris://wallpaper` (or, for the Linux video
server, that server's own loopback origin) and navigation away from those
origins is denied by the webview host. Telemetry is local. It is pushed
into the page only as a property bag (`cpu`, memory, battery, network
rates). It is not uploaded by Furis.

## Logging

Stderr logs can contain connector names and wallpaper paths. They must not
contain secrets. Do not add token or environment dumps to tracing fields.
