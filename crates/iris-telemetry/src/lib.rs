//! System telemetry for wallpaper uniforms and power policy.
//!
//! A background thread samples CPU, memory, network, and battery on a 500 ms
//! cadence and publishes the result through [`arc_swap::ArcSwap`]. The frame
//! loop only loads that snapshot. Fullscreen detection uses the same cadence.

#![deny(unsafe_code)]

mod game_mode;
mod metrics;
mod power;
mod session;

pub use game_mode::{
    any_output_covered, coverage_ratio, covers_output, probe_covered, sway_tree_is_fullscreen,
    union_covers_output, PixelRect,
};
pub use metrics::{
    percent_unit, track_child, unit_interval, untrack_child, Hub, TelemetrySnapshot,
    DEFAULT_INTERVAL,
};
pub use power::{net_unit, PowerSource, PowerState, NET_FULL_SCALE_BPS};
pub use session::SessionProbe;

/// Fullscreen or borderless-game focus, as of the latest sample.
pub fn is_fullscreen_app_active(hub: &Hub) -> bool {
    hub.is_fullscreen_app_active()
}
