//! Session lock and suspend state.
//!
//! On Linux a locked session or a sleeping machine hides the desktop, so the
//! daemon pauses every wallpaper while either flag is set. Lock state comes
//! from logind's `LockedHint` on the system bus. When logind is not available
//! (a non-systemd session), lock state falls back to the desktop ScreenSaver
//! interfaces on the session bus. Suspend state comes from logind's
//! `PrepareForSleep` signal. A missing bus or service leaves the flags false
//! so the wallpaper keeps playing.
//!
//! Other platforms always report false here. Windows uses a native desktop
//! session and power notification probe instead.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Background lock/suspend state. Cloneable and lock-free to read.
#[derive(Clone, Default)]
pub struct SessionProbe {
    locked: Arc<AtomicBool>,
    suspended: Arc<AtomicBool>,
}

impl SessionProbe {
    /// Start the listeners on background threads.
    #[cfg(target_os = "linux")]
    pub fn start() -> Self {
        use std::time::Duration;

        /// How long the screen saver fallback runs before logind is retried.
        const FALLBACK: Duration = Duration::from_secs(30);
        /// Pause between logind attempts while it is unavailable.
        const RETRY: Duration = Duration::from_secs(5);

        fn watch_lock(probe: SessionProbe) {
            loop {
                match watch_logind_lock(&probe) {
                    Ok(()) => tracing::debug!("logind lock stream ended"),
                    Err(err) => tracing::debug!("logind lock probe: {err}"),
                }
                // The stream that owned the flag is gone; its last value is
                // stale and must not keep wallpapers paused forever.
                probe.clear_locked();
                // Screen saver polling is only a fallback. Run it for a
                // bounded window so logind is retried instead of being
                // abandoned for the rest of the process lifetime.
                if let Err(err) = watch_screensaver_lock(&probe, FALLBACK) {
                    tracing::debug!("screensaver lock probe: {err}");
                    probe.clear_locked();
                }
                std::thread::sleep(RETRY);
            }
        }

        let probe = Self::default();
        let lock_probe = probe.clone();
        if let Err(err) = std::thread::Builder::new()
            .name("iris-session-lock".to_owned())
            .spawn(move || watch_lock(lock_probe))
        {
            tracing::debug!("session lock probe thread: {err}");
        }
        let suspend_probe = probe.clone();
        if let Err(err) = std::thread::Builder::new()
            .name("iris-session-suspend".to_owned())
            .spawn(move || watch_suspend(suspend_probe))
        {
            tracing::debug!("session suspend probe thread: {err}");
        }
        probe
    }

    /// Start no listeners. Other platforms use their own native probe.
    #[cfg(not(target_os = "linux"))]
    pub fn start() -> Self {
        Self::default()
    }

    #[cfg(any(target_os = "linux", test))]
    fn set_locked(&self, locked: bool) {
        self.locked.store(locked, Ordering::Relaxed);
    }

    /// Drop a lock value whose source stream ended or failed.
    #[cfg(any(target_os = "linux", test))]
    fn clear_locked(&self) {
        self.set_locked(false);
    }

    #[cfg(any(target_os = "linux", test))]
    fn set_suspended(&self, suspended: bool) {
        self.suspended.store(suspended, Ordering::Relaxed);
    }

    /// Drop a suspend value whose source stream ended or failed.
    #[cfg(any(target_os = "linux", test))]
    fn clear_suspended(&self) {
        self.set_suspended(false);
    }

    /// True while the desktop session is locked.
    pub fn locked(&self) -> bool {
        self.locked.load(Ordering::Relaxed)
    }

    /// True from `PrepareForSleep(true)` until the matching `false`.
    pub fn suspended(&self) -> bool {
        self.suspended.load(Ordering::Relaxed)
    }
}

#[cfg(target_os = "linux")]
fn watch_logind_lock(probe: &SessionProbe) -> zbus::Result<()> {
    use zbus::blocking::{Connection, Proxy};

    let conn = Connection::system()?;
    let reply = conn.call_method(
        Some("org.freedesktop.login1"),
        "/org/freedesktop/login1",
        Some("org.freedesktop.login1.Manager"),
        "GetSession",
        &("auto",),
    )?;
    let path: zbus::zvariant::OwnedObjectPath = reply.body().deserialize()?;
    let proxy = Proxy::new(
        &conn,
        "org.freedesktop.login1",
        path.as_str(),
        "org.freedesktop.login1.Session",
    )?;
    let changes = proxy.receive_property_changed::<bool>("LockedHint");
    if let Ok(locked) = proxy.get_property::<bool>("LockedHint") {
        probe.set_locked(locked);
    }
    for change in changes {
        if let Ok(locked) = change.get() {
            probe.set_locked(locked);
        }
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn watch_screensaver_lock(probe: &SessionProbe, window: std::time::Duration) -> zbus::Result<()> {
    use std::time::{Duration, Instant};

    use zbus::blocking::{Connection, Proxy};

    fn get_active(proxy: &Proxy<'_>) -> Option<bool> {
        let reply = proxy.call_method("GetActive", &()).ok()?;
        reply.body().deserialize::<bool>().ok()
    }

    let conn = Connection::session()?;
    let gnome = Proxy::new(
        &conn,
        "org.gnome.ScreenSaver",
        "/org/gnome/ScreenSaver",
        "org.gnome.ScreenSaver",
    )?;
    let freedesktop = Proxy::new(
        &conn,
        "org.freedesktop.ScreenSaver",
        "/org/freedesktop/ScreenSaver",
        "org.freedesktop.ScreenSaver",
    )?;
    let deadline = Instant::now() + window;
    let mut seen = false;
    while Instant::now() < deadline {
        if let Some(active) = get_active(&gnome).or_else(|| get_active(&freedesktop)) {
            probe.set_locked(active);
            seen = true;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    // A bus that never answered leaves the previous value stale; drop it so
    // wallpapers are not paused forever by a dead fallback source.
    if !seen {
        probe.clear_locked();
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn watch_suspend(probe: SessionProbe) {
    use std::time::Duration;

    loop {
        match watch_logind_suspend(&probe) {
            Ok(()) => tracing::debug!("logind suspend stream ended"),
            Err(err) => tracing::debug!("logind suspend probe: {err}"),
        }
        // No state was delivered after this point: a stale `true` would keep
        // every wallpaper paused after a bus restart or reconnect.
        probe.clear_suspended();
        std::thread::sleep(Duration::from_secs(5));
    }
}

#[cfg(target_os = "linux")]
fn watch_logind_suspend(probe: &SessionProbe) -> zbus::Result<()> {
    use zbus::blocking::{Connection, Proxy};

    let conn = Connection::system()?;
    let proxy = Proxy::new(
        &conn,
        "org.freedesktop.login1",
        "/org/freedesktop/login1",
        "org.freedesktop.login1.Manager",
    )?;
    let signals = proxy.receive_signal("PrepareForSleep")?;
    for message in signals {
        let sleeping: bool = message.body().deserialize()?;
        probe.set_suspended(sleeping);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags_start_false_and_flip_independently() {
        let probe = SessionProbe::default();
        assert!(!probe.locked());
        assert!(!probe.suspended());
        probe.set_locked(true);
        assert!(probe.locked());
        assert!(!probe.suspended());
        probe.set_suspended(true);
        assert!(probe.suspended());
        probe.set_locked(false);
        assert!(!probe.locked());
        assert!(probe.suspended());
    }

    #[test]
    fn clearing_a_stale_flag_resumes_the_wallpapers() {
        // A lock/suspend stream that ends or fails must not leave the flag
        // set: nothing would ever clear it and every wallpaper stays paused.
        let probe = SessionProbe::default();
        probe.set_locked(true);
        probe.set_suspended(true);
        probe.clear_locked();
        assert!(!probe.locked());
        assert!(probe.suspended(), "the other flag is independent");
        probe.clear_suspended();
        assert!(!probe.suspended());
    }
}
