//! Background sampler. The frame loop never calls into `sysinfo`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use arc_swap::ArcSwap;
use serde::{Deserialize, Serialize};
use sysinfo::{
    CpuRefreshKind, MemoryRefreshKind, Networks, ProcessRefreshKind, ProcessesToUpdate,
    RefreshKind, System,
};

use crate::game_mode::{probe_covered, probe_fullscreen, PixelRect};
use crate::power::{self, net_unit, PowerSource, PowerState};

/// Default poll period. Long enough that the sampler stays under a fraction of a core.
pub const DEFAULT_INTERVAL: Duration = Duration::from_millis(1000);

/// One published sample. Rates and fractions are `0.0..=1.0`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TelemetrySnapshot {
    /// Average CPU, `0.0..=1.0`.
    pub cpu_global: f32,
    /// First 16 logical processors. Unused slots stay `0.0`.
    pub cpu_cores: [f32; 16],
    /// Resident bytes.
    pub ram_used: u64,
    /// Installed bytes. Zero when the probe could not read memory.
    pub ram_total: u64,
    /// `ram_used / ram_total`, or `0.0` when the total is unknown.
    pub ram_fraction: f32,
    /// Receive rate normalized to 100 MiB/s.
    pub net_rx_rate: f32,
    /// Transmit rate normalized to 100 MiB/s.
    pub net_tx_rate: f32,
    /// Battery fraction. `1.0` when no pack is present.
    pub battery_level: f32,
    /// The pack is charging.
    pub charging: bool,
    /// Discharging. Pacing may drop.
    pub on_battery: bool,
    /// AC or battery.
    pub power: PowerSource,
    /// CPU of this process only, `0.0..` (1.0 = one full core).
    pub engine_cpu: f32,
    /// Resident bytes of this process only.
    pub engine_ram_used: u64,
}

impl Default for TelemetrySnapshot {
    fn default() -> Self {
        Self {
            cpu_global: 0.0,
            cpu_cores: [0.0; 16],
            ram_used: 0,
            ram_total: 0,
            ram_fraction: 0.0,
            net_rx_rate: 0.0,
            net_tx_rate: 0.0,
            battery_level: 1.0,
            charging: false,
            on_battery: false,
            power: PowerSource::Ac,
            engine_cpu: 0.0,
            engine_ram_used: 0,
        }
    }
}

struct Stamped {
    snap: TelemetrySnapshot,
    at: Instant,
}

/// Per-output coverage from the latest probe. Empty until a probe has run.
pub(crate) type CoveredOutputs = Arc<ArcSwap<Vec<bool>>>;

/// Live sampler. Dropping it stops the thread.
pub struct Hub {
    current: Arc<ArcSwap<Stamped>>,
    previous: Arc<ArcSwap<Stamped>>,
    outputs: Arc<ArcSwap<Vec<PixelRect>>>,
    covered: CoveredOutputs,
    interval: Duration,
    fullscreen: Arc<AtomicBool>,
    stop: Option<Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl Hub {
    /// Start sampling. `interval` is clamped to 200 ms..=5 s.
    pub fn start(interval: Duration) -> Self {
        let interval = clamp_interval(interval);
        let now = Instant::now();
        let initial = Arc::new(Stamped {
            snap: TelemetrySnapshot::default(),
            at: now,
        });
        let current = Arc::new(ArcSwap::from(Arc::clone(&initial)));
        let previous = Arc::new(ArcSwap::from(initial));
        let fullscreen = Arc::new(AtomicBool::new(false));
        let outputs = Arc::new(ArcSwap::from_pointee(Vec::new()));
        let covered = Arc::new(ArcSwap::from_pointee(Vec::new()));
        let (stop, stop_rx) = mpsc::channel();
        let current_thread = Arc::clone(&current);
        let previous_thread = Arc::clone(&previous);
        let fullscreen_thread = Arc::clone(&fullscreen);
        let outputs_thread = Arc::clone(&outputs);
        let covered_thread = Arc::clone(&covered);
        let thread = thread::Builder::new()
            .name("iris-telemetry".to_owned())
            .spawn(move || {
                sample_loop(
                    interval,
                    current_thread,
                    previous_thread,
                    fullscreen_thread,
                    outputs_thread,
                    covered_thread,
                    stop_rx,
                );
            })
            .ok();
        if thread.is_none() {
            tracing::warn!("telemetry thread did not start; metrics stay at the idle snapshot");
        }
        Self {
            current,
            previous,
            outputs,
            covered,
            interval,
            fullscreen,
            stop: Some(stop),
            thread,
        }
    }

    /// Latest sample. This is an atomic load.
    pub fn snapshot(&self) -> TelemetrySnapshot {
        self.current.load().snap.clone()
    }

    /// Previous sample, for the shader blend.
    pub fn previous(&self) -> TelemetrySnapshot {
        self.previous.load().snap.clone()
    }

    /// `0.0` at the latest poll, `1.0` when the next poll is due.
    pub fn blend(&self, now: Instant) -> f32 {
        let at = self.current.load().at;
        let elapsed = now.saturating_duration_since(at).as_secs_f32();
        let span = self.interval.as_secs_f32();
        if span <= 0.0 {
            return 1.0;
        }
        (elapsed / span).clamp(0.0, 1.0)
    }

    /// Foreground fullscreen or borderless game, from the last probe.
    pub fn is_fullscreen_app_active(&self) -> bool {
        self.fullscreen.load(Ordering::Relaxed)
    }

    /// Tell the sampler which monitor rectangles to test coverage against.
    pub fn set_outputs(&self, outputs: Vec<PixelRect>) {
        self.outputs.store(Arc::new(outputs));
    }

    /// Coverage per output, in the order given to `set_outputs`.
    /// Empty when no outputs were ever set.
    pub fn covered_outputs(&self) -> Vec<bool> {
        self.covered.load().as_ref().clone()
    }

    /// Coverage of one output, matched by its rectangle. Unknown output: false.
    pub fn is_output_covered(&self, rect: PixelRect) -> bool {
        let outputs = self.outputs.load();
        let covered = self.covered.load();
        outputs
            .iter()
            .position(|output| *output == rect)
            .and_then(|index| covered.get(index).copied())
            .unwrap_or(false)
    }

    /// AC, or battery when the latest sample says the pack is discharging.
    pub fn power_source(&self) -> PowerSource {
        self.snapshot().power
    }
}

impl Drop for Hub {
    fn drop(&mut self) {
        self.stop.take();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn clamp_interval(interval: Duration) -> Duration {
    interval.clamp(Duration::from_millis(200), Duration::from_secs(5))
}

fn sample_loop(
    interval: Duration,
    current: Arc<ArcSwap<Stamped>>,
    previous: Arc<ArcSwap<Stamped>>,
    fullscreen: Arc<AtomicBool>,
    outputs: Arc<ArcSwap<Vec<PixelRect>>>,
    covered: Arc<ArcSwap<Vec<bool>>>,
    stop: Receiver<()>,
) {
    let mut system = System::new_with_specifics(
        RefreshKind::new()
            .with_cpu(CpuRefreshKind::new().with_cpu_usage())
            .with_memory(MemoryRefreshKind::new().with_ram())
            .with_processes(ProcessRefreshKind::new().with_cpu().with_memory()),
    );
    system.refresh_cpu_usage();
    system.refresh_memory_specifics(MemoryRefreshKind::new().with_ram());
    // Only the engine's own processes are read: the daemon and its tracked
    // children (mpv). Scanning every process each second was pure waste.
    let pids = engine_pids();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&pids),
        true,
        ProcessRefreshKind::new().with_cpu().with_memory(),
    );
    let mut networks = Networks::new_with_refreshed_list();
    let mut last = Instant::now();
    // The first process sample has no earlier timestamp to compare against,
    // so sysinfo reports a lifetime average. Publish zero for that sample.
    let mut warmed = false;
    loop {
        match stop.recv_timeout(interval) {
            Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        let now = Instant::now();
        let seconds = now.saturating_duration_since(last).as_secs_f64().max(0.001);
        last = now;
        system.refresh_cpu_usage();
        system.refresh_memory_specifics(MemoryRefreshKind::new().with_ram());
        let pids = engine_pids();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&pids),
            true,
            ProcessRefreshKind::new().with_cpu().with_memory(),
        );
        networks.refresh();
        let mut snap = collect(&system, &networks, seconds, read_power());
        let (engine_cpu, engine_ram_used) = collect_engine(&system);
        snap.engine_cpu = if warmed { engine_cpu } else { 0.0 };
        snap.engine_ram_used = engine_ram_used;
        warmed = true;
        fullscreen.store(probe_fullscreen(), Ordering::Relaxed);
        let rects = outputs.load();
        covered.store(Arc::new(probe_covered(rects.as_ref())));
        let stamped = Arc::new(Stamped {
            snap,
            at: Instant::now(),
        });
        let prior = current.load_full();
        previous.store(prior);
        current.store(stamped);
    }
}

fn collect(
    system: &System,
    networks: &Networks,
    seconds: f64,
    power: PowerState,
) -> TelemetrySnapshot {
    let mut cores = [0.0; 16];
    for (index, cpu) in system.cpus().iter().take(16).enumerate() {
        cores[index] = percent_unit(cpu.cpu_usage());
    }
    let total = system.total_memory();
    let used = system.used_memory();
    let ram_fraction = if total == 0 {
        0.0
    } else {
        unit_interval(used as f32 / total as f32)
    };
    let mut rx = 0u64;
    let mut tx = 0u64;
    for (_name, data) in networks {
        rx = rx.saturating_add(data.received());
        tx = tx.saturating_add(data.transmitted());
    }
    TelemetrySnapshot {
        cpu_global: percent_unit(system.global_cpu_usage()),
        cpu_cores: cores,
        ram_used: used,
        ram_total: total,
        ram_fraction,
        net_rx_rate: net_unit(rx as f64 / seconds),
        net_tx_rate: net_unit(tx as f64 / seconds),
        battery_level: unit_interval(power.level),
        charging: power.charging,
        on_battery: power.on_battery,
        power: power.source,
        engine_cpu: 0.0,
        engine_ram_used: 0,
    }
}

/// Child processes that belong to the engine, such as the embedded mpv for a
/// video wallpaper. Their CPU and memory count as the engine's own: the work
/// moved out of the daemon process into these children, and the UI would
/// otherwise report an idle engine while mpv decodes and renders.
static ENGINE_CHILDREN: Mutex<Vec<u32>> = Mutex::new(Vec::new());

/// Start counting `pid` as part of the engine.
pub fn track_child(pid: u32) {
    if pid == 0 {
        return;
    }
    if let Ok(mut list) = ENGINE_CHILDREN.lock() {
        if !list.contains(&pid) {
            list.push(pid);
        }
    }
}

/// Stop counting `pid` (its process ended or the player was dropped).
pub fn untrack_child(pid: u32) {
    if let Ok(mut list) = ENGINE_CHILDREN.lock() {
        list.retain(|value| *value != pid);
    }
}

fn engine_pids() -> Vec<sysinfo::Pid> {
    let mut pids = vec![sysinfo::Pid::from(std::process::id() as usize)];
    if let Ok(list) = ENGINE_CHILDREN.lock() {
        for pid in list.iter() {
            pids.push(sysinfo::Pid::from(*pid as usize));
        }
    }
    pids
}

fn collect_engine(system: &System) -> (f32, u64) {
    let own = sysinfo::Pid::from(std::process::id() as usize);
    let mut found_self = false;
    let mut cpu_percent = 0.0f32;
    let mut ram = 0u64;
    for pid in engine_pids() {
        let Some(proc) = system.process(pid) else {
            continue;
        };
        if pid == own {
            found_self = true;
        }
        cpu_percent += proc.cpu_usage();
        ram = ram.saturating_add(proc.memory());
    }
    if !found_self {
        return (0.0, 0);
    }
    (engine_share(cpu_percent, system.cpus().len()), ram)
}

/// Share of the whole machine, `0.0..=1.0`.
///
/// sysinfo reports a process as a percent of one core (`100` = one core
/// busy, `1600` = every core of a 16-core machine). Task Manager shows the
/// share of every core, so divide by the logical core count before the value
/// leaves this crate.
pub fn engine_share(percent_of_one_core: f32, logical_cores: usize) -> f32 {
    if !percent_of_one_core.is_finite() {
        return 0.0;
    }
    let cores = logical_cores.max(1) as f32;
    unit_interval(percent_of_one_core / 100.0 / cores)
}

/// Map a percent in `0..=100` onto `0.0..=1.0`. Non-finite values become `0.0`.
pub fn percent_unit(percent: f32) -> f32 {
    if !percent.is_finite() {
        return 0.0;
    }
    unit_interval(percent / 100.0)
}

/// Clamp a finite value into `0.0..=1.0`.
pub fn unit_interval(value: f32) -> f32 {
    if !value.is_finite() {
        0.0
    } else {
        value.clamp(0.0, 1.0)
    }
}

fn read_power() -> PowerState {
    #[cfg(windows)]
    {
        read_power_windows()
    }
    #[cfg(not(windows))]
    {
        read_power_linux()
    }
}

#[cfg(not(windows))]
fn read_power_linux() -> PowerState {
    let root = std::path::Path::new("/sys/class/power_supply");
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return PowerState::plugged_in(),
    };
    let mut capacity = None;
    let mut status = None;
    let mut ac_online = None;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("BAT") {
            capacity = read_small(&path.join("capacity")).or(capacity);
            status = read_small(&path.join("status")).or(status);
        } else if name.starts_with("AC") || name.starts_with("ADP") {
            if let Some(text) = read_small(&path.join("online")) {
                ac_online = match text.trim() {
                    "1" => Some(true),
                    "0" => Some(false),
                    _ => ac_online,
                };
            }
        }
    }
    power::from_linux_sysfs(capacity.as_deref(), status.as_deref(), ac_online)
}

#[cfg(not(windows))]
fn read_small(path: &std::path::Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    if text.len() > 64 {
        return None;
    }
    Some(text)
}

#[cfg(windows)]
#[allow(unsafe_code)]
fn read_power_windows() -> PowerState {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: `status` is a local SYSTEM_POWER_STATUS. GetSystemPowerStatus
    // writes that struct and does not retain the pointer. A failure means the
    // platform has no power reading, which is reported as AC.
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() {
        return PowerState::plugged_in();
    }
    power::from_win32(
        status.ACLineStatus,
        status.BatteryLifePercent,
        status.BatteryFlag,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracked_children_join_the_engine_process_list_once() {
        untrack_child(4242);
        let before = engine_pids().len();
        track_child(0);
        assert_eq!(engine_pids().len(), before, "pid 0 is ignored");
        track_child(4242);
        track_child(4242);
        let pids = engine_pids();
        assert_eq!(pids.len(), before + 1);
        assert!(pids.contains(&sysinfo::Pid::from(4242usize)));
        assert!(pids.contains(&sysinfo::Pid::from(std::process::id() as usize)));
        untrack_child(4242);
        assert_eq!(engine_pids().len(), before);
    }

    #[test]
    fn percents_and_non_finite_values_stay_in_range() {
        assert_eq!(percent_unit(0.0), 0.0);
        assert_eq!(percent_unit(50.0), 0.5);
        assert_eq!(percent_unit(250.0), 1.0);
        assert_eq!(percent_unit(f32::NAN), 0.0);
        assert_eq!(unit_interval(f32::INFINITY), 0.0);
    }

    #[test]
    fn engine_cpu_is_a_share_of_every_core() {
        // One full core on a 16-core machine is 6.25% in Task Manager.
        assert!((engine_share(100.0, 16) - 0.0625).abs() < 1e-6);
        assert!((engine_share(50.0, 4) - 0.125).abs() < 1e-6);
        assert_eq!(engine_share(0.0, 16), 0.0);
        assert_eq!(engine_share(f32::NAN, 16), 0.0);
        // A process that saturates every core still reports 100%.
        assert_eq!(engine_share(1600.0, 16), 1.0);
        // A missing core count must not divide by zero.
        assert_eq!(engine_share(100.0, 0), 1.0);
    }

    #[test]
    fn the_blend_reaches_one_when_the_interval_elapses() {
        let hub = Hub {
            current: Arc::new(ArcSwap::from_pointee(Stamped {
                snap: TelemetrySnapshot::default(),
                at: Instant::now() - Duration::from_millis(500),
            })),
            previous: Arc::new(ArcSwap::from_pointee(Stamped {
                snap: TelemetrySnapshot::default(),
                at: Instant::now(),
            })),
            interval: Duration::from_millis(500),
            outputs: Arc::new(ArcSwap::from_pointee(Vec::new())),
            covered: Arc::new(ArcSwap::from_pointee(Vec::new())),
            fullscreen: Arc::new(AtomicBool::new(false)),
            stop: None,
            thread: None,
        };
        assert_eq!(hub.blend(Instant::now()), 1.0);
        assert!(!hub.is_fullscreen_app_active());
        assert_eq!(hub.power_source(), PowerSource::Ac);
    }
}
