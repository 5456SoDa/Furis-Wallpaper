import { useCallback, useEffect, useRef } from "react";
import {
  ensureDaemon,
  errorText,
  fetchMonitors,
  fetchStatus,
  fetchTelemetry,
  shutdownDaemon,
} from "../api";
import { useDaemonStore } from "../store";

const HISTORY_LIMIT = 28;

/**
 * Daemon polling now writes into the Zustand daemon store instead of local
 * state, so only the components subscribed to a field re-render.
 * Returns stable action callbacks; components read state via useDaemonStore.
 */
export function useDaemonPolling() {
  const mounted = useRef(true);
  const runningRef = useRef(false);

  const refresh = useCallback(async () => {
    const set = useDaemonStore.getState().setDaemon;
    try {
      const [displayRows, status] = await Promise.all([fetchMonitors(), fetchStatus()]);
      if (!mounted.current) return;
      runningRef.current = status.running;
      set({ monitors: displayRows, wallpapers: status.wallpapers, running: status.running, error: null, loading: false });
    } catch (err) {
      if (!mounted.current) return;
      runningRef.current = false;
      set({ running: false, error: errorText(err), loading: false });
    }
  }, []);

  const reconnect = useCallback(async () => {
    const set = useDaemonStore.getState().setDaemon;
    set({ reconnecting: true });
    try {
      await ensureDaemon();
      await refresh();
      return true;
    } catch (err) {
      if (mounted.current) set({ running: false, error: errorText(err) });
      return false;
    } finally {
      if (mounted.current) set({ reconnecting: false });
    }
  }, [refresh]);

  const stop = useCallback(async () => {
    const set = useDaemonStore.getState().setDaemon;
    set({ reconnecting: true });
    try {
      await shutdownDaemon();
      if (mounted.current) {
        runningRef.current = false;
        set({ running: false, wallpapers: [], error: null });
      }
      return true;
    } catch (err) {
      if (mounted.current) set({ error: errorText(err) });
      return false;
    } finally {
      if (mounted.current) set({ reconnecting: false });
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    let timerId: number | undefined;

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
      .catch(() => {})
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
      const set = useDaemonStore.getState().setDaemon;
      try {
        const sample = await fetchTelemetry();
        if (stopped) return;
        // History tracks the Furis engine's own CPU, not the whole machine.
        const enginePct = sample.engine_cpu != null ? Math.max(0, Math.min(100, Math.round(sample.engine_cpu * 100))) : null;
        const ramPct = sample.engine_ram_used != null ? Math.max(0, Math.min(100, Math.round(sample.engine_ram_used / 1024 / 1024))) : null;
        const patch: Partial<ReturnType<typeof useDaemonStore.getState>> = { telemetry: sample };
        if (enginePct !== null && enginePct !== lastCpu) {
          lastCpu = enginePct;
          patch.cpuHistory = [...useDaemonStore.getState().cpuHistory.slice(-(HISTORY_LIMIT - 1)), enginePct];
        }
        if (ramPct !== null && ramPct !== lastRam) {
          lastRam = ramPct;
          patch.ramHistory = [...useDaemonStore.getState().ramHistory.slice(-(HISTORY_LIMIT - 1)), ramPct];
        }
        set(patch);
      } catch {
        if (!stopped) set({ telemetry: null });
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

  return { refresh, reconnect, stop };
}
