//! Daemon-owned rotation timer shared by the Linux and Windows frame loops.

use std::time::{Duration, Instant};

use iris_core::{playlist_next_index, PlaylistStatus, WallpaperConfig};

/// Playlist rotation state owned by the daemon.
pub(crate) struct PlaylistState {
    pub items: Vec<WallpaperConfig>,
    pub interval_secs: u64,
    pub shuffle: bool,
    pub enabled: bool,
    pub current: Option<usize>,
    pub next_due: Option<Instant>,
}

impl PlaylistState {
    pub fn new(
        items: Vec<WallpaperConfig>,
        interval_secs: u64,
        shuffle: bool,
        enabled: bool,
        previous_current: Option<usize>,
        now: Instant,
    ) -> Self {
        let current = previous_current.filter(|index| *index < items.len());
        let next_due = if enabled && !items.is_empty() {
            Some(now + Duration::from_secs(interval_secs.max(1)))
        } else {
            None
        };
        Self {
            items,
            interval_secs,
            shuffle,
            enabled,
            current,
            next_due,
        }
    }

    pub fn status(&self, now: Instant) -> PlaylistStatus {
        PlaylistStatus {
            enabled: self.enabled && !self.items.is_empty(),
            count: self.items.len(),
            current_index: self.current,
            current_id: self
                .current
                .and_then(|index| self.items.get(index))
                .map(|c| c.id.clone()),
            next_in_secs: match (self.enabled, self.next_due) {
                (true, Some(due)) => Some(due.saturating_duration_since(now).as_secs()),
                _ => None,
            },
            interval_secs: self.interval_secs,
        }
    }

    pub fn due(&self, now: Instant) -> bool {
        self.enabled && self.next_due.is_some_and(|due| now >= due)
    }

    pub fn advance(
        &mut self,
        now: Instant,
        random_pick: impl Fn(usize) -> usize,
    ) -> Option<WallpaperConfig> {
        if self.items.is_empty() {
            return None;
        }
        let index = playlist_next_index(self.items.len(), self.current, self.shuffle, random_pick)?;
        self.current = Some(index);
        self.next_due = if self.enabled {
            Some(now + Duration::from_secs(self.interval_secs.max(1)))
        } else {
            None
        };
        self.items.get(index).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iris_core::{MonitorTarget, Playback, ScaleMode, WallpaperSource};
    use std::path::PathBuf;

    fn item(id: &str) -> WallpaperConfig {
        WallpaperConfig {
            id: id.to_owned(),
            source: WallpaperSource::Image {
                path: PathBuf::from("a.png"),
            },
            target: MonitorTarget::All,
            playback: Playback::default(),
            audio_reactive: false,
            volume: 1.0,
            fps_cap: None,
            scale: ScaleMode::Fill,
            pause_on_fullscreen: true,
            pause_on_game: true,
            react_to_mouse: true,
            battery_fps: Some(15),
            render_scale: 1.0,
            battery_static: false,
            gpu_preference: iris_core::GpuPreference::Auto,
        }
    }

    #[test]
    fn status_reports_seconds_until_next_advance() {
        let now = Instant::now();
        let state = PlaylistState::new(vec![item("a"), item("b")], 30, false, true, None, now);
        let status = state.status(now + Duration::from_secs(10));
        assert!(status.enabled);
        assert_eq!(status.count, 2);
        assert_eq!(status.next_in_secs, Some(20));
    }

    #[test]
    fn advance_cycles_in_order_and_resets_due() {
        let now = Instant::now();
        let mut state = PlaylistState::new(vec![item("a"), item("b")], 30, false, true, None, now);
        assert!(!state.due(now));
        assert!(state.due(now + Duration::from_secs(30)));
        let first = state
            .advance(now + Duration::from_secs(30), |_| 0)
            .expect("first");
        assert_eq!(first.id, "a");
        assert_eq!(state.current, Some(0));
        let second = state
            .advance(now + Duration::from_secs(60), |_| 0)
            .expect("second");
        assert_eq!(second.id, "b");
        assert_eq!(state.current, Some(1));
        let third = state
            .advance(now + Duration::from_secs(90), |_| 0)
            .expect("third");
        assert_eq!(third.id, "a");
    }

    #[test]
    fn shuffle_never_repeats_the_current_item() {
        let now = Instant::now();
        let mut state = PlaylistState::new(
            vec![item("a"), item("b"), item("c")],
            30,
            true,
            true,
            Some(1),
            now,
        );
        let picked = state
            .advance(now + Duration::from_secs(30), |_| 1)
            .expect("pick");
        assert_eq!(picked.id, "c");
        assert_eq!(state.current, Some(2));
    }

    #[test]
    fn disabled_playlist_has_no_due_time() {
        let now = Instant::now();
        let state = PlaylistState::new(vec![item("a")], 30, false, false, None, now);
        assert!(!state.due(now + Duration::from_secs(999)));
        assert_eq!(state.status(now).next_in_secs, None);
    }
}
