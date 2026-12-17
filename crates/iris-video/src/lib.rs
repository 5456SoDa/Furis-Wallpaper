//! Video playback for wallpaper use.
//!
//! Linux uses FFmpeg (VA-API / CUDA hardware decode, then software) and
//! yields YUV planes to the renderer. Windows runs an embedded mpv process
//! that decodes on the GPU and draws into the wallpaper window through
//! `--wid`, so frames never pass through the daemon. GIFs do not go through
//! a video decoder: [`GifPlayer`] on Windows splits a GIF into composed RGBA
//! frames and the daemon uploads the frame that is due.

mod error;
mod frame;

#[cfg(target_os = "linux")]
mod session;

#[cfg(windows)]
mod gif_player;
#[cfg(windows)]
mod mpv_session;

pub use error::Error;
pub use frame::{DecodedVideoFrame, Matrix, Picture, Plane};

#[cfg(target_os = "linux")]
pub use session::{HwBackend, PlaybackOptions, VideoInfo, VideoPlayer};

#[cfg(windows)]
pub use gif_player::{GifFrame, GifPlayer};
#[cfg(windows)]
pub use mpv_session::{FitMode, PlaybackOptions, VideoPlayer};

/// `true` where video playback is available (Linux FFmpeg, Windows mpv).
pub fn supported() -> bool {
    cfg!(any(target_os = "linux", windows))
}
