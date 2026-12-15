//! User-level state directory shared by the manager and the daemon.

use std::ffi::OsStr;
use std::path::PathBuf;

/// Directory holding `active-wallpaper.json`, `original-wallpaper.txt`, and the Safe Mode marker.
pub fn state_dir() -> PathBuf {
    state_dir_from(
        std::env::var_os("LOCALAPPDATA").as_deref(),
        std::env::var_os("XDG_STATE_HOME").as_deref(),
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .as_deref(),
    )
}

/// Resolve the state directory from explicit environment values.
pub fn state_dir_from(
    local_app_data: Option<&OsStr>,
    xdg_state_home: Option<&OsStr>,
    home: Option<&OsStr>,
) -> PathBuf {
    // On non-Windows targets the `#[cfg(windows)]` block below is compiled out,
    // so mark the parameter as intentionally unused there.
    #[cfg(not(windows))]
    let _ = local_app_data;

    fn non_empty(v: Option<&OsStr>) -> Option<&OsStr> {
        v.filter(|s| !s.is_empty())
    }
    #[cfg(windows)]
    if let Some(local) = non_empty(local_app_data) {
        return PathBuf::from(local).join("iris").join("state");
    }
    if let Some(xdg) = non_empty(xdg_state_home) {
        return PathBuf::from(xdg).join("iris");
    }
    if let Some(home) = non_empty(home) {
        return PathBuf::from(home)
            .join(".local")
            .join("state")
            .join("iris");
    }
    std::env::temp_dir().join("iris")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsStr;

    #[cfg(not(windows))]
    #[test]
    fn xdg_state_home_wins_on_unix() {
        let dir = state_dir_from(
            None,
            Some(OsStr::new("/x/state")),
            Some(OsStr::new("/home/a")),
        );
        assert_eq!(dir, PathBuf::from("/x/state/iris"));
    }

    #[test]
    fn home_fallback_is_local_state_not_relative() {
        let dir = state_dir_from(None, None, Some(OsStr::new("/home/a")));
        assert_eq!(dir, PathBuf::from("/home/a/.local/state/iris"));
    }

    #[cfg(windows)]
    #[test]
    fn windows_prefers_localappdata_over_xdg() {
        let dir = state_dir_from(
            Some(OsStr::new(r"C:\Users\a\AppData\Local")),
            Some(OsStr::new(r"C:\xdg")),
            Some(OsStr::new(r"C:\Users\a")),
        );
        assert_eq!(
            dir,
            PathBuf::from(r"C:\Users\a\AppData\Local")
                .join("iris")
                .join("state")
        );
    }
}
