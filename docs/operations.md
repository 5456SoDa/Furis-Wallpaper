# Operations

This page is the runbook for a machine that runs Furis. Version 0.3.1 has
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
| Video or GIF on Windows | Media Foundation and `image` decode into a GPU slot, state `playing` |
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
platforms. Windows video files stay silent by design because the Media
Foundation Source Reader never opens an audio stream; Windows playlist
rotation and mute state still apply to scenes and web wallpapers.

## Power and fullscreen

Both the daemon and the wallpaper default to pausing on fullscreen and on a
detected game. Pause happens only when the probe says a fullscreen app is
active and both flags allow it. The probe ignores the Win32 class
`IrisWallpaper`. On Sway, a node counts when it is focused and its fullscreen
mode is set.

On battery, the effective frame cap is the minimum of `fps_cap` and
`battery_fps` when both are set. `battery_fps` defaults to 15. A missing
battery sensor is treated as AC at charge `1.0`, so a desktop does not throttle.

The telemetry sampler runs every 500 ms on a background thread. The first CPU
reading is `0` until a second sample exists. The frame loop only loads the
published snapshot.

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
