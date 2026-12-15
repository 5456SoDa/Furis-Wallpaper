//! Safe Mode marker: after 3 daemon crashes in 60 s the manager writes
//! `safe-mode` next to the saved wallpaper and skips auto-start on the next launch.

use std::path::{Path, PathBuf};

fn marker_path_in(dir: &Path) -> PathBuf {
    dir.join("safe-mode")
}

pub fn is_active_in(dir: &Path) -> bool {
    marker_path_in(dir).is_file()
}

pub fn activate_in(dir: &Path, last_wallpaper: &str) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|err| err.to_string())?;
    std::fs::write(marker_path_in(dir), format!("{last_wallpaper}\n"))
        .map_err(|err| err.to_string())
}

pub fn clear_in(dir: &Path) -> Result<(), String> {
    let path = marker_path_in(dir);
    if path.is_file() {
        std::fs::remove_file(path).map_err(|err| err.to_string())?;
    }
    Ok(())
}

pub fn is_active() -> bool {
    is_active_in(&iris_core::state_dir())
}

pub fn activate(last_wallpaper: &str) -> Result<(), String> {
    activate_in(&iris_core::state_dir(), last_wallpaper)
}

pub fn clear() -> Result<(), String> {
    clear_in(&iris_core::state_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_roundtrip_and_clear() {
        let dir = std::env::temp_dir().join(format!("iris-safemode-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(!is_active_in(&dir));
        activate_in(&dir, "clip.mp4").expect("activate");
        assert!(is_active_in(&dir));
        assert!(
            std::fs::read_to_string(dir.join("safe-mode"))
                .unwrap()
                .contains("clip.mp4")
        );
        clear_in(&dir).expect("clear");
        assert!(!is_active_in(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
