//! Windows power hints for the daemon process.
//!
//! EcoQoS (`PROCESS_POWER_THROTTLING_EXECUTION_SPEED`) lets Windows schedule
//! the process on efficiency cores and lower its clock. A paused or idle
//! wallpaper daemon does not need full speed, so the frame loop turns the hint
//! on while nothing plays and off again before the first frame.

/// Ask Windows to run this process in EcoQoS mode, or take the hint back.
///
/// Returns `true` when the call succeeded. A failure is not fatal: the daemon
/// keeps its normal scheduling.
#[cfg(windows)]
#[allow(unsafe_code)]
pub fn set_eco_qos(enabled: bool) -> bool {
    use windows::Win32::System::Threading::{
        GetCurrentProcess, ProcessPowerThrottling, SetProcessInformation,
        PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
    };

    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: 1,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: if enabled {
            PROCESS_POWER_THROTTLING_EXECUTION_SPEED
        } else {
            0
        },
    };
    // SAFETY: `state` is a live local struct of the size passed to Windows,
    // and `GetCurrentProcess` returns a pseudo handle that must not be closed.
    unsafe {
        SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            &state as *const _ as *const core::ffi::c_void,
            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        )
        .is_ok()
    }
}

/// Non-Windows builds have no EcoQoS hint.
#[cfg(not(windows))]
pub fn set_eco_qos(_enabled: bool) -> bool {
    false
}
