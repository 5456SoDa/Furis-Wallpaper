//! Shared contract between the Iris manager and `lumora-daemon`.
//!
//! This crate owns the JSON-RPC messages, the daemon configuration schema,
//! process logging, and the async length-prefixed frame helpers. The Linux
//! daemon still drives its socket with `calloop`. The Windows daemon and the
//! manager use the listeners and streams in [`transport`], which crates a
//! pipe whose descriptor admits the current user (see
//! `iris_backend_windows::pipe_security_attributes`). This crate does not
//! talk to Wayland or link a GPU backend.

#![forbid(unsafe_code)]

pub mod config;
pub mod error;
pub mod ipc;
pub mod logging;
pub mod paths;
pub mod transport;

pub use config::{named_pipe_path, DaemonConfig, IpcEndpoint, LogConfig};
pub use error::Error;
pub use ipc::{
    playlist_next_index, FrameDecoder, GpuPreference, IpcCall, IpcErrorBody, IpcRequest,
    IpcResponse, MonitorInfo, MonitorTarget, Playback, PlaylistStatus, RequestId, ResponseBody,
    RunState, ScaleMode, TelemetryReport, WallpaperConfig, WallpaperSource, WallpaperStatus,
    JSONRPC_VERSION, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
#[cfg(windows)]
pub use iris_backend_windows::NamedPipeListener;
pub use logging::{init as init_logging, log_dir, log_file};
pub use paths::{state_dir, state_dir_from};
#[cfg(unix)]
pub use transport::bind_unix;
pub use transport::{read_payload, write_bytes, write_payload};
