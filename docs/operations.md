# Operations

This page is the runbook for a machine that runs Furis. Version 0.4.1 has
installer packages for Windows and Linux, and no daemon config file. The
process uses built-in defaults.

## Processes

| Binary | How it starts | What "healthy" looks like |
| --- | --- | --- |
| `furis-daemon` | `cargo run -p furis-daemon --bin furis-daemon`, or the manager supervisor | The IPC endpoint accepts `ping` and `list_monitors` |
| `furis` | `bun run tauri dev`, or the bundled app | The tray shows a screen count. The window lists monitors |

The manager starts the daemon when the endpoint is down. It retries for about
3 seconds (`BUDGET` in `src-tauri/src/supervisor.rs`) and then surfaces the
error in the tray. The daemon is spawned in its own process group with
`kill_on_drop(false)`, so hiding or closing the manager does not signal it.

Quit Manager exits the tray process and leaves the daemon running. Stop
Wallpaper sends `clear_wallpaper` for every output. The `shutdown` IPC method
still clears wallpaper slots and, on Linux, removes the socket file. The tray
does not send it.

The `furis-daemon` binary sets `DaemonConfig::restore_wallpaper = true` and,
about 200 ms after the socket opens on Linux (or at startup on Windows),
reapplies `active-wallpaper.json` from the shared state directory when that
file is present. The state directory is `$XDG_STATE_HOME/iris` (default
`~/.local/state/iris`) on Linux and `%LOCALAPPDATA%\iris\state` on Windows.
Library tests call `run_with` with `restore_wallpaper = false`, so they do not
restore a wallpaper. Clear removes the file when no assignment remains.

`packaging/furis-daemon.service` is an optional user unit for
`graphical-session.target`. The build does not install it.

## Endpoints

The daemon listens on `DaemonConfig::default()`.

| Platform | Endpoint |
| --- | --- |
| Linux, `$XDG_RUNTIME_DIR` set | `$XDG_RUNTIME_DIR/iris/iris.sock` |
| Linux, otherwise | `/tmp/iris-$UID/iris.sock` (private `0700` directory owned by the user) |
| Windows | `\\.\pipe\iris-ipc-{user}` |

`{user}` keeps ASCII letters, digits, `_`, and `-`, at most 64 characters.
Anything else is stripped. An empty result becomes `user`.

Linux rejects a named-pipe config before it listens. Windows rejects a Unix
socket config. A second daemon on the same path fails at bind time: Linux probes
the existing socket before replacing a dead socket file. It restricts only the
`iris` and `iris-<uid>` parent directories to `0700` (owned by the user, refusing
symlinks and foreign owners) and sets socket permissions to `0600`; Windows
requires `first_pipe_instance(true)` when binding. Stop the existing process or remove a
stale socket only after you have confirmed the daemon is gone:

```bash
ss -lx | grep iris.sock
```

## Logs

The daemon writes tracing to stderr and mirrors every line to a daily log file,
`furis-daemon-<YYYY-MM-DD>.log`, inside `log_dir()`:
`%LOCALAPPDATA%\iris\logs` on Windows, `$XDG_STATE_HOME/iris/logs` on Linux,
or `<temp>/iris/logs` when neither variable is set. The filter is the config
default, `info`. `init_logging` does not read `RUST_LOG`. A second subscriber
in the same process returns `Error::LogInit`.

Library tests call `run_with` and do not install the subscriber, so a test
binary can own logging itself.

Useful events:

| Event | Meaning |
| --- | --- |
| `listening on …` | Windows pipe is bound |
| `apply {output}` warning | That output failed. Other outputs may still be up |
| `webview hardware acceleration failed` | Software-raster retry is next |
| `wayland unavailable for web wallpaper` | Web placement uses a virtual 1920×1080 monitor |
| `workerw injection` warning | The shell has no wallpaper WorkerW. The window stays borderless |

## Apply a wallpaper

The manager is the supported control surface. IPC clients speak the same
calls. See [ipc.md](ipc.md).

An apply that fails validation never reaches the daemon: the client rejects
an empty id, a non-finite playback rate outside `(0, 8]`, a volume outside
`0..=1`, and a frame cap outside `1..=1000`.

Per-output results:

| Outcome | Daemon behavior |
| --- | --- |
| Image, scene, or video decodes | GPU slot, state `playing` |
| Web document opens | Web slot, state `playing` |
| Video or GIF on Windows | Video plays through embedded `mpv` in the wallpaper window; GIF decodes with `image` into a GPU slot, state `playing` |
| Webview fails after the software retry | Slot state `failed`, IPC error, daemon stays up |
| No decodable image in a non-web directory | IPC load error |

Pause and resume accept a target or every output. A user pause is remembered.
If fullscreen policy still matches, the next policy tick may pause the slot
again after a user resume. Failed slots are not auto-paused.

## Playlist and audio

`set_playlist`, `get_playlist`, and `advance_playlist` drive a daemon-owned
rotation timer (`crates/iris-daemon/src/playlist.rs`) shared by Linux and
Windows, so rotation continues while the manager window is closed. `set_audio`
changes mute or volume on running wallpapers without a new apply on both
platforms. On Windows, video audio is handled by embedded `mpv`; muted
playback opens no audio device, and unmuting a video that started muted
restarts the player once so it can open one. Windows playlist rotation and
mute state apply to video, scenes, and web wallpapers alike.

## Updates and Workshop

The manager checks the latest GitHub release once a day at startup when
**Check for updates** is on. When a newer version is found, the update banner
and Settings > About show **Update now**. That calls `install_update`, which
downloads the release installer that matches the platform
(`*_x64-setup.exe` / `*_arm64-setup.exe` on Windows, `*.deb` on Linux),
requires the `sha256:` digest that GitHub records for the asset, verifies the
download while streaming it to `<temp>/furis-update/<tag>/`, and only then
starts the installer. Windows runs the NSIS installer with `/S` and closes the
manager after a short delay. On Linux, `pkexec dpkg -i <package>` is used when
available (the manager exits), otherwise `xdg-open` hands the verified `.deb`
to the desktop installer and the manager stays open. A failed check or
download shows a toast and leaves the current version running; **Open
downloads** still links to the GitHub release page. The manager does not
update the engine or scoped permissions on its own.

Workshop installs land in `Pictures/Furis/Imports` and are recorded in
`workshop-installed.json` in the manager data directory
(`%LOCALAPPDATA%\iris\workshop-installed.json` on Windows,
`$XDG_DATA_HOME/iris/workshop-installed.json` on Linux, falling back to
`$HOME/iris/workshop-installed.json`). The Workshop view lists those items
with an **Uninstall** action that deletes the tracked file and its manifest
entry; files that vanished outside Furis are pruned from the list on open.
Uninstall only accepts paths from the manifest that resolve inside
`Pictures/Furis/Imports`. The Workshop view is always reachable from the
Library toolbar, and shows the installed list even when no catalog URL was
built in. Catalog loading requires the catalog's `.sig` file and a matching
`FURIS_WORKSHOP_PUBLIC_KEY`; see [building.md](building.md) for signing and
[security-model.md](security-model.md) for the trust rules.

## Power and fullscreen

Both the daemon and the wallpaper default to pausing on fullscreen and on a
detected game. Pause happens only when the probe says a fullscreen app is
active and both flags allow it. The probe ignores the Win32 class
`IrisWallpaper`. On Sway, a node counts when it is focused and its fullscreen
mode is set.

On battery, the effective frame cap is the minimum of `fps_cap` and
`battery_fps` when both are set. `battery_fps` defaults to 15. A missing
battery sensor is treated as AC at charge `1.0`, so a desktop does not throttle.
The manager UI no longer exposes FPS caps and does not send `fps_cap` or
`battery_fps`; these limits apply only to scenes and GIFs and to IPC clients
that set them explicitly. Video pacing is owned by `mpv` on Windows and by the
FFmpeg clock on Linux.

The telemetry sampler runs every 500 ms on a background thread. The first CPU
reading is `0` until a second sample exists. The frame loop only loads the
published snapshot.

On Linux, `iris-telemetry::SessionProbe` watches the desktop session on
background D-Bus threads. Lock state comes from logind's session `LockedHint`
on the system bus (`GetSession("auto")` then property changes). If logind is
unavailable, the probe polls `GetActive` on `org.gnome.ScreenSaver` or
`org.freedesktop.ScreenSaver` on the session bus every 500 ms. Suspend state
comes from logind's `PrepareForSleep(bool)` signal on the system bus. A locked
or suspended session pauses every GPU and web wallpaper even when fullscreen
pausing is off; unlocking or resuming re-evaluates policy and resumes slots
this policy paused. Playlist rotation is skipped while locked or suspended.
If neither bus nor service is present, both flags stay false and wallpapers
keep playing. Probe errors are logged at debug level and retried every 5
seconds; the daemon event loop never blocks on D-Bus. Windows uses its native
session-change and power notifications for the same pause behavior.

## Shutdown and recovery

1. Quit from the tray, or send IPC `shutdown`.
2. Confirm the socket or pipe is gone.
3. If the daemon was killed with a signal, delete a leftover
   `$XDG_RUNTIME_DIR/iris/iris.sock` or `/tmp/iris-$UID/iris.sock` before
   starting again. A live process still holding the socket must be stopped
   first.
4. Start the manager or `furis-daemon` again. The last active assignment saved in
   `active-wallpaper.json` in the state directory is automatically restored on
   startup unless Stop Wallpaper cleared it.

## Safe Mode

The manager watchdog counts daemon crashes. After 3 crashes within 60 seconds
it restores the desktop wallpaper and writes `safe-mode` to the state
directory. The marker persists across manager restarts: on the next launch the
manager stays in Safe Mode and skips daemon auto-start until the user clears it
from the Safe Mode banner.

## Capacity

| Limit | Value |
| --- | --- |
| IPC frame | 16 MiB, rejected from the length prefix before the body is read |
| Protocol | Version `1`, JSON-RPC `2.0` |
| Image file inside a wallpaper load | 256 MiB |
| Image edge | 16 384 px |
| Animated GIF | 600 frames, 512 MiB total |
| Web asset served by `iris://` | 256 MiB |
| `project.json` read while classifying a web wallpaper | 8 MiB |
| Scene images compiled into one package | 64 |
| Scene particle defs | 32 |
| Directory entries walked while searching for a still | 4 096 |

A wallpaper inside these caps can still be slow to decode. That stalls the
apply call; the manager crash watchdog only reacts to daemon exits, not slow
decodes.
