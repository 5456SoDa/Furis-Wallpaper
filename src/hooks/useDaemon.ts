import { useCallback, useEffect, useRef, useState } from "react";
import {
  ensureDaemon,
  errorText,
  fetchMonitors,
  fetchStatus,
  fetchTelemetry,
  shutdownDaemon,
} from "../api";
import type { MonitorInfo, TelemetryReport, WallpaperStatus } from "../types";

export interface DaemonState {
  monitors: MonitorInfo[];
  wallpapers: WallpaperStatus[];
  telemetry: TelemetryReport | null;
  cpuHistory: number[];
  ramHistory: number[];
  running: boolean;
  loading: boolean;
  reconnecting: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  reconnect: () => Promise<boolean>;
  stop: () => Promise<boolean>;
}

const HISTORY_LIMIT = 28;

export function useDaemon(): DaemonState {
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [wallpapers, setWallpapers] = useState<WallpaperStatus[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryReport | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const runningRef = useRef(false);
  runningRef.current = running;

  const refresh = useCallback(async () => {
    try {
      const [displayRows, status] = await Promise.all([fetchMonitors(), fetchStatus()]);
      if (!mounted.current) return;
      setMonitors(displayRows);
      setWallpapers(status.wallpapers);
      setRunning(status.running);
      setError(null);
    } catch (err) {
      if (!mounted.current) return;
      setRunning(false);
      setError(errorText(err));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  const reconnect = useCallback(async () => {
    setReconnecting(true);
    try {
      await ensureDaemon();
      await refresh();
      return true;
    } catch (err) {
      if (mounted.current) {
        setRunning(false);
        setError(errorText(err));
      }
      return false;
    } finally {
      if (mounted.current) setReconnecting(false);
    }
  }, [refresh]);

  const stop = useCallback(async () => {
    setReconnecting(true);
    try {
      await shutdownDaemon();
      if (mounted.current) {
        setRunning(false);
        setWallpapers([]);
        setError(null);
      }
      return true;
    } catch (err) {
      if (mounted.current) setError(errorText(err));
      return false;
    } finally {
      if (mounted.current) setReconnecting(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    let timerId: number | undefined;

    // A hidden window costs power for nothing: poll far slower until the
    // user looks at it again.
    const hidden = () => document.visibilityState === "hidden";
    const schedule = () => {
      const delay = hidden() ? 6000 : runningRef.current ? 2000 : 4000;
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        void refresh().finally(() => {
          if (!cancelled) schedule();
        });
      }, delay);
    };

    void ensureDaemon()
      .catch(() => {
        // refresh() captures connection state and error copy cleanly.
      })
      .finally(() => {
        if (cancelled) return;
        void refresh().finally(() => {
          if (!cancelled) schedule();
        });
      });

    return () => {
      mounted.current = false;
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [refresh]);

  useEffect(() => {
    let stopped = false;
    let timerId: number | undefined;
    let lastCpu = -1;
    let lastRam = -1;
    const hidden = () => document.visibilityState === "hidden";

    const pollTelemetry = async () => {
      try {
        const sample = await fetchTelemetry();
        if (stopped) return;
        setTelemetry(sample);
        const cpuPct = Math.max(0, Math.min(100, Math.round(sample.cpu * 100)));
        const ramPct = Math.max(0, Math.min(100, Math.round(sample.ram_fraction * 100)));
        // Only append when the value moved: an unchanged sample does not
        // need a repaint of the whole manager.
        if (cpuPct !== lastCpu) {
          lastCpu = cpuPct;
          setCpuHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), cpuPct]);
        }
        if (ramPct !== lastRam) {
          lastRam = ramPct;
          setRamHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), ramPct]);
        }
      } catch {
        if (!stopped) setTelemetry(null);
      } finally {
        if (!stopped) timerId = window.setTimeout(pollTelemetry, hidden() ? 5000 : 1000);
      }
    };

    const onVisibility = () => {
      if (stopped || hidden()) return;
      window.clearTimeout(timerId);
      void pollTelemetry();
    };

    void pollTelemetry();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return {
    monitors,
    wallpapers,
    telemetry,
    cpuHistory,
    ramHistory,
    running,
    loading,
    reconnecting,
    error,
    refresh,
    reconnect,
    stop,
  };
}
