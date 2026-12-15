import { useCallback, useEffect, useRef, useState } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { getVersion } from "@tauri-apps/api/app";
import {
  autostartStatus,
  daemonLogDir,
  defaultLibraryPath,
  errorText,
  gnomeExtensionStatus,
  installGnomeExtension,
  setAutostart,
} from "../api";
import {
  ACCENT_PRESETS,
  GLASS_PRESETS,
  defaultSettings,
  isHexColour,
  type ManagerSettings,
  type ThemeMode,
} from "../settings";
import type { ExtensionStatus, ScaleMode } from "../types";
import { t, type Language } from "../i18n";
import { IconCheckCircle, IconFolder, IconRefresh, IconStop } from "./ui/Icons";
import { Badge, Button, SegmentedControl, Switch } from "./ui/Primitives";

interface SettingsPanelProps {
  settings: ManagerSettings;
  onChange: (next: ManagerSettings) => void;
  onNotify: (tone: "success" | "error" | "info", title: string, detail?: string) => void;
  daemonRunning: boolean;
  daemonBusy: boolean;
  onRestartDaemon: () => Promise<void>;
  onStopDaemon: () => Promise<void>;
  latestVersion?: string | null;
}

const THEME_OPTIONS: { value: ThemeMode; labelKey: string }[] = [
  { value: "system", labelKey: "settings.themeSystem" },
  { value: "light", labelKey: "settings.themeLight" },
  { value: "dark", labelKey: "settings.themeDark" },
];

const SCALE_OPTIONS: { value: ScaleMode; labelKey: string }[] = [
  { value: "fill", labelKey: "scale.fill" },
  { value: "fit", labelKey: "scale.fit" },
  { value: "stretch", labelKey: "scale.stretch" },
  { value: "center", labelKey: "scale.center" },
];

const RENDER_SCALE_PRESETS = [
  { label: "100%", value: 1 },
  { label: "75%", value: 0.75 },
  { label: "50%", value: 0.5 },
];

const GPU_OPTIONS: { value: ManagerSettings["gpuPreference"]; labelKey: string }[] = [
  { value: "auto", labelKey: "settings.gpuAuto" },
  { value: "discrete", labelKey: "settings.gpuDiscrete" },
  { value: "integrated", labelKey: "settings.gpuIntegrated" },
];

const FPS_PRESETS = [
  { labelKey: "settings.uncapped", value: "" },
  { label: "30", value: "30" },
  { label: "60", value: "60" },
];

const BATTERY_PRESETS = [
  { label: "15 fps", value: "15" },
  { label: "24 fps", value: "24" },
  { label: "30 fps", value: "30" },
  { labelKey: "settings.same", value: "" },
];

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "th", label: "ไทย" },
];

export function SettingsPanel({
  settings,
  onChange,
  onNotify,
  daemonRunning,
  daemonBusy,
  onRestartDaemon,
  onStopDaemon,
  latestVersion,
}: SettingsPanelProps) {
  const [pathDraft, setPathDraft] = useState(settings.libraryPath);
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [extStatus, setExtStatus] = useState<ExtensionStatus | null>(null);
  const [extBusy, setExtBusy] = useState(false);
  const [extError, setExtError] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const savedFirst = useRef(true);
  useEffect(() => {
    if (savedFirst.current) { savedFirst.current = false; return; }
    setShowSaved(true);
    const id = window.setTimeout(() => setShowSaved(false), 1000);
    return () => window.clearTimeout(id);
  }, [settings]);

  useEffect(() => {
    setPathDraft(settings.libraryPath);
  }, [settings.libraryPath]);

  const refreshExtension = useCallback(async () => {
    setExtError(null);
    try {
      const status = await gnomeExtensionStatus();
      setExtStatus(status);
    } catch (err) {
      setExtError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void refreshExtension();
  }, [refreshExtension]);

  useEffect(() => {
    let active = true;
    autostartStatus()
      .then((value) => {
        if (active) setAutostartState(value);
      })
      .catch(() => {
        // Not supported on this platform: keep the section hidden.
        if (active) setAutostartState(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(null));
  }, []);

  async function onToggleAutostart(next: boolean) {
    setAutostartBusy(true);
    try {
      await setAutostart(next);
      setAutostartState(next);
      onNotify(
        "success",
        next ? t(settings.language, "settings.autoOn") : t(settings.language, "settings.autoOff"),
        next ? t(settings.language, "settings.autoOnHint") : undefined,
      );
    } catch (err) {
      onNotify("error", t(settings.language, "settings.autoChangeFailed"), errorText(err));
    } finally {
      setAutostartBusy(false);
    }
  }

  async function onInstallExtension() {
    setExtBusy(true);
    setExtError(null);
    try {
      const status = await installGnomeExtension();
      setExtStatus(status);
      onNotify(
        "success",
        t(settings.language, "settings.extUpdated"),
        status.needs_relogin
          ? t(settings.language, "settings.extReloginHint")
          : t(settings.language, "settings.extState", { state: status.state }),
      );
    } catch (err) {
      const msg = errorText(err);
      setExtError(msg);
      onNotify("error", t(settings.language, "settings.extInstallFailed"), msg);
    } finally {
      setExtBusy(false);
    }
  }

  function patch(partial: Partial<ManagerSettings>) {
    onChange({ ...settings, ...partial });
  }

  // The path saves itself: Browse, Detect default, Enter, or leaving the
  // field all write the folder at once, so the old Save path button is gone.
  function commitPath(next: string) {
    const trimmed = next.trim();
    if (!trimmed || trimmed === settings.libraryPath) return;
    setPathDraft(trimmed);
    patch({ libraryPath: trimmed });
    onNotify("success", t(settings.language, "settings.folderSaved"), trimmed);
  }

  const navItems: { id: string; key: "settings.appearance" | "settings.playbackTitle" | "settings.performanceTitle" | "settings.autostart" | "settings.daemon" }[] = [
    { id: "settings-appearance", key: "settings.appearance" },
    { id: "settings-playback", key: "settings.playbackTitle" },
    { id: "settings-performance", key: "settings.performanceTitle" },
    { id: "settings-desktop", key: "settings.autostart" },
    { id: "settings-about", key: "settings.daemon" },
  ];
  const [activeSection, setActiveSection] = useState<string>("settings-appearance");
  useEffect(() => {
    const root = document.querySelector("main");
    const sections = navItems
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!sections.length || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const first = visible[0]?.target.id;
        if (first) setActiveSection(first);
      },
      { root: root ?? null, rootMargin: "-8% 0px -72% 0px", threshold: 0 },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extStatus?.gnome, autostart]);
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[960px] items-start gap-4 pb-6 lg:gap-5 pr-2">
      <nav aria-label={t(settings.language, "page.settings.title")} className="sticky top-4 hidden w-[168px] shrink-0 flex-col gap-0.5 lg:flex">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => {
                setActiveSection(item.id);
                document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              className={`relative rounded-[6px] px-3 py-2 text-left text-sm font-medium transition-colors ${
                active
                  ? "bg-primary-tint text-primary-ink"
                  : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {active ? (
                <span aria-hidden="true" className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full bg-primary" />
              ) : null}
              {t(settings.language, item.key)}
            </button>
          );
        })}
        <p aria-live="polite" className={`mt-2 px-3 text-xs text-muted-foreground transition-opacity duration-[var(--dur-slow)] ${showSaved ? "opacity-100" : "opacity-0"}`}>{t(settings.language, "settings.saved")}</p>
      </nav>
      <div className="min-w-0 flex-1 space-y-6">
      {/* Appearance & Workspace */}
      <section id="settings-appearance" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 rounded-[8px] p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.appearance")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.appearanceHint")}
            </p>
          </div>
          <SegmentedControl
            ariaLabel={t(settings.language, "settings.themeLabel")}
            options={THEME_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
            value={settings.theme}
            onChange={(theme) => patch({ theme })}
          />
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.language")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(settings.language, "settings.languageHint")}
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Language"
              options={LANGUAGE_OPTIONS}
              value={settings.language}
              onChange={(language) => patch({ language })}
            />
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.accent")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(settings.language, "settings.accentHint")}
              </p>
            </div>
            <div className="flex max-w-[300px] flex-wrap items-center gap-1.5">
              {ACCENT_PRESETS.map((preset) => {
                const active = settings.accentColor === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    title={preset.label}
                    aria-label={`${preset.label} accent`}
                    aria-pressed={active}
                    onClick={() => patch({ accentColor: preset.value })}
                    className={`size-6 shrink-0 rounded-full border-2 transition-transform hover:scale-110 ${
                      active ? "border-foreground" : "border-transparent"
                    }`}
                    style={{
                      background:
                        preset.value === "" ? "var(--iris-default-accent, #4c3fe0)" : preset.value,
                    }}
                  />
                );
              })}
              <label
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-1/70 px-2 text-xs text-muted-foreground hover:text-foreground"
                title={t(settings.language, "settings.pickColour")}
              >
                <input
                  type="color"
                  aria-label={t(settings.language, "settings.customAccent")}
                  value={isHexColour(settings.accentColor) ? settings.accentColor : "#4c3fe0"}
                  onChange={(event) => patch({ accentColor: event.currentTarget.value })}
                  className="size-4 cursor-pointer border-0 bg-transparent p-0"
                />
                {t(settings.language, "settings.custom")}
              </label>
            </div>
          </div>
        </div>


          <div className="mt-5 w-full min-w-0 max-w-full border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.glass")}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t(settings.language, "settings.glassHint")}</p>
              </div>
            <Switch
              label={t(settings.language, "settings.glassOn")}
              checked={settings.acrylic}
              onChange={(acrylic) => patch({ acrylic })}
            />
          </div>
                    <div className="mt-3 grid w-full min-w-0 max-w-full grid-cols-[repeat(auto-fit,minmax(min(140px,100%),1fr))] gap-1.5" role="group" aria-label={t(settings.language, "settings.glass")}>
            {GLASS_PRESETS.map((preset, idx) => {
              const active = settings.glassPreset === idx;
              return (
                <button
                  key={preset.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ glassPreset: idx, glassOpacity: preset.alpha })}
                  className={`inline-flex h-8 min-w-0 items-center gap-2 rounded-[8px] border px-2.5 text-xs font-medium ${
                    active ? "border-primary bg-primary-tint text-primary-ink" : "border-border bg-surface-1 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border border-white/20" style={{ background: preset.tintBase }} />
                  <span className="min-w-0 truncate">{preset.name}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.glassOpacity")}</span>
            <input
              aria-label={t(settings.language, "settings.glassOpacity")}
              type="range"
              min={0.15}
              max={0.85}
              step={0.01}
              value={settings.glassOpacity}
              disabled={!settings.acrylic}
              onChange={(event) => patch({ glassOpacity: Number(event.currentTarget.value) })}
              className="w-44 accent-primary disabled:opacity-40"
            />
            <span className="tabular-nums font-mono text-xs text-foreground">{Math.round(settings.glassOpacity * 100)}%</span>
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <label htmlFor="settings-library-path" className="block text-xs font-medium text-muted-foreground">
            {t(settings.language, "settings.libraryDir")}
          </label>
          <div className="mt-1.5 flex w-full min-w-0 max-w-full flex-wrap gap-2">
            <input
              id="settings-library-path"
              value={pathDraft}
              placeholder={t(settings.language, "settings.libraryPlaceholder")}
              onChange={(event) => setPathDraft(event.currentTarget.value)}
              onBlur={(event) => commitPath(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              spellCheck={false}
              className="h-9 w-full min-w-0 flex-[1_1_100%] rounded-[var(--radius-sm)] border border-border bg-input px-3 font-mono text-xs text-foreground"
            />
            <Button
              className="min-w-0 shrink"
              variant="primary"
              size="md"
              onClick={async () => {
                try {
                  const picked = await openFolderDialog({
                    directory: true,
                    multiple: false,
                    title: t(settings.language, "settings.chooseFolder"),
                    defaultPath: settings.libraryPath || undefined,
                  });
                  if (typeof picked !== "string" || !picked) return;
                  setPathDraft(picked);
                  patch({ libraryPath: picked });
                  onNotify("success", t(settings.language, "settings.librarySaved"), picked);
                } catch (err) {
                  onNotify("error", t(settings.language, "settings.folderPickerFailed"), errorText(err));
                }
              }}
            >
              <IconFolder size={14} />
              <span>{t(settings.language, "settings.browse")}</span>
            </Button>
            <Button
              className="min-w-0 shrink"
              variant="outline"
              size="md"
              onClick={async () => {
                try {
                  const def = await defaultLibraryPath();
                  setPathDraft(def);
                  patch({ libraryPath: def });
                  onNotify("info", t(settings.language, "settings.defaultRestored"), def);
                } catch (err) {
                  onNotify("error", t(settings.language, "settings.defaultQueryFailed"), errorText(err));
                }
              }}
            >
              {t(settings.language, "settings.detectDefault")}
            </Button>
          </div>
        </div>
      </section>

      {/* Playback & Audio Defaults */}
      <section id="settings-playback" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 space-y-5 rounded-[8px] p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.playbackTitle")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(settings.language, "settings.playbackHint")}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t(settings.language, "settings.defaultScaling")}</p>
            <SegmentedControl
              ariaLabel={t(settings.language, "settings.scaleAria")}
              options={SCALE_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
              value={settings.scale}
              onChange={(scale) => patch({ scale })}
              size="md"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">{t(settings.language, "settings.rateLabel")}</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.rate}×
              </span>
            </div>
            <input
              type="range"
              aria-label={t(settings.language, "settings.rateAria")}
              min={0.25}
              max={2}
              step={0.25}
              value={Math.min(2, Math.max(0.25, settings.rate))}
              onChange={(event) => patch({ rate: Number(event.currentTarget.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">{t(settings.language, "settings.volumeLabel")}</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.muted ? t(settings.language, "settings.muted") : `${Math.round(settings.volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              aria-label={t(settings.language, "settings.volumeAria")}
              min={0}
              max={1}
              step={0.05}
              disabled={settings.muted}
              value={settings.volume}
              onChange={(event) => patch({ volume: Number(event.currentTarget.value) })}
              className="w-full accent-primary disabled:opacity-40"
            />
          </div>
        </div>

        <div className="divide-y divide-border border-t border-border pt-2">
          <Switch
            label={t(settings.language, "settings.loop")}
            description={t(settings.language, "settings.loopHint")}
            checked={settings.looping}
            onChange={(looping) => patch({ looping })}
          />
          <Switch
            label={t(settings.language, "settings.mute")}
            description={t(settings.language, "settings.muteHint")}
            checked={settings.muted}
            onChange={(muted) => patch({ muted })}
          />
          <Switch
            label={t(settings.language, "settings.audioReactive")}
            description={t(settings.language, "settings.audioReactiveHint")}
            checked={settings.audioReactive}
            onChange={(audioReactive) => patch({ audioReactive })}
          />
          <Switch
            label={t(settings.language, "settings.reactToMouse")}
            description={t(settings.language, "settings.reactToMouseHint")}
            checked={settings.reactToMouse}
            onChange={(reactToMouse) => patch({ reactToMouse })}
          />
          <Switch
            label={t(settings.language, "settings.tintWithWallpaper")}
            description={t(settings.language, "settings.tintWithWallpaperHint")}
            checked={settings.tintWithWallpaper}
            onChange={(tintWithWallpaper) => patch({ tintWithWallpaper })}
          />
          <Switch
            label={t(settings.language, "settings.checkUpdates")}
            description={t(settings.language, "settings.checkUpdatesHint")}
            checked={settings.checkForUpdates}
            onChange={(checkForUpdates) => patch({ checkForUpdates })}
          />
          <p className="pt-3 text-xs leading-relaxed text-muted-foreground">{t(settings.language, "settings.codecHint")}</p>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              className="capsule-button"
              onClick={() => void openUrl("https://apps.microsoft.com/detail/9n4d0msmp0pt").catch(() => undefined)}
            >
              {t(settings.language, "settings.installVp9")}
            </button>
            <button
              type="button"
              className="capsule-button"
              onClick={() => void openUrl("https://apps.microsoft.com/detail/9mvzqvxjbq9v").catch(() => undefined)}
            >
              {t(settings.language, "settings.installAv1")}
            </button>
          </div>
        </div>
      </section>

      {/* Performance & Power Guardrails */}
      <section id="settings-performance" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 space-y-5 rounded-[8px] p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.performanceTitle")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(settings.language, "settings.performanceHint")}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <span className="block text-xs font-medium text-muted-foreground">{t(settings.language, "settings.renderScale")}</span>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {RENDER_SCALE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => patch({ renderScale: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.renderScale === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(settings.language, "settings.renderScaleHint")}
            </p>
          </div>
          <div>
            <span className="block text-xs font-medium text-muted-foreground">{t(settings.language, "settings.gpu")}</span>
            <div className="mt-1.5">
              <SegmentedControl
                ariaLabel={t(settings.language, "settings.gpuAria")}
                options={GPU_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
                value={settings.gpuPreference}
                onChange={(gpuPreference) => patch({ gpuPreference })}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(settings.language, "settings.gpuHint")}
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-fps-cap" className="block text-xs font-medium text-muted-foreground">
              {t(settings.language, "settings.fpsCapLabel")}
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                id="settings-fps-cap"
                inputMode="numeric"
                value={settings.fpsCap}
                placeholder={t(settings.language, "settings.uncapped")}
                onChange={(event) => patch({ fpsCap: event.currentTarget.value })}
                className="h-8 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 tabular-nums font-mono text-xs text-foreground"
              />
              {FPS_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => patch({ fpsCap: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.fpsCap === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {"labelKey" in preset && preset.labelKey ? t(settings.language, preset.labelKey as never) : preset.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{t(settings.language, "settings.fpsCapHint")}</p>
          </div>

          <div>
            <label htmlFor="settings-battery-fps" className="block text-xs font-medium text-muted-foreground">
              {t(settings.language, "settings.batteryFps")}
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                id="settings-battery-fps"
                inputMode="numeric"
                value={settings.batteryFps}
                placeholder={t(settings.language, "settings.same")}
                onChange={(event) => patch({ batteryFps: event.currentTarget.value })}
                className="h-8 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 tabular-nums font-mono text-xs text-foreground"
              />
              {BATTERY_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => patch({ batteryFps: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.batteryFps === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-border border-t border-border pt-2">
          <Switch
            label={t(settings.language, "settings.batteryStatic")}
            description={t(settings.language, "settings.batteryStaticHint")}
            checked={settings.batteryStatic}
            onChange={(batteryStatic) => patch({ batteryStatic })}
          />
          <Switch
            label={t(settings.language, "settings.pauseFullscreen")}
            description={t(settings.language, "settings.pauseFullscreenHint")}
            checked={settings.pauseOnFullscreen}
            onChange={(pauseOnFullscreen) => patch({ pauseOnFullscreen })}
          />
          <Switch
            label={t(settings.language, "settings.pauseGame")}
            description={t(settings.language, "settings.pauseGameHint")}
            checked={settings.pauseOnGame}
            onChange={(pauseOnGame) => patch({ pauseOnGame })}
          />
        </div>
      </section>

      {/* GNOME Shell Wayland Extension Integration. Linux + GNOME only: the
          section is hidden everywhere else, including Windows. */}
      {extStatus?.gnome ? (
      <section id="settings-gnome" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 space-y-4 rounded-[8px] p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {t(settings.language, "settings.gnome")}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.gnomeHint")}
            </p>
          </div>
          {extStatus ? (
            <Badge
              tone={
                !extStatus.gnome
                  ? "neutral"
                  : extStatus.state.toLowerCase() === "active"
                    ? "success"
                    : extStatus.installed
                      ? "warning"
                      : "danger"
              }
              dot={extStatus.gnome}
            >
              {extStatus.gnome ? extStatus.state : t(settings.language, "settings.extNotGnome")}
            </Badge>
          ) : null}
        </div>

        {extError ? (
          <p className="text-xs text-destructive">{extError}</p>
        ) : extStatus ? (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface-2/60 p-4 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extInstalled")}</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  {extStatus.installed_version !== null
                    ? `v${extStatus.installed_version}`
                    : t(settings.language, "settings.extNotInstalled")}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extBundled")}</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  v{extStatus.bundled_version}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extStatus")}</span>
                <p className="mt-0.5 font-medium text-foreground">
                  {extStatus.needs_relogin
                    ? t(settings.language, "settings.extRelogin")
                    : extStatus.installed
                      ? extStatus.state
                      : t(settings.language, "settings.extMissing")}
                </p>
              </div>
            </div>

            <p className="break-all font-mono text-xs text-muted-foreground">
              {extStatus.path}
            </p>
            {extStatus.detail ? (
              <p className="text-muted-foreground">{extStatus.detail}</p>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t(settings.language, "settings.extChecking")}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={extBusy}
            onClick={() => void onInstallExtension()}
          >
            <IconCheckCircle size={14} />
            <span>
              {extBusy
                ? t(settings.language, "settings.extInstalling")
                : extStatus?.installed
                  ? t(settings.language, "settings.extReinstall")
                  : t(settings.language, "settings.extInstall")}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={extBusy}
            onClick={() => void refreshExtension()}
          >
            <IconRefresh size={13} />
            <span>{t(settings.language, "settings.extRefresh")}</span>
          </Button>
        </div>
      </section>
      ) : null}

      {autostart !== null ? (
        <section id="settings-desktop" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 space-y-4 rounded-[8px] p-6">
          <div>
            <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.autostart")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.autostartHint")}
            </p>
          </div>
          <Switch
            label={t(settings.language, "settings.autostartOn")}
            description={
              autostart
                ? t(settings.language, "settings.autoListed")
                : t(settings.language, "settings.autoOffHint")
            }
            checked={autostart}
            disabled={autostartBusy}
            onChange={(next) => void onToggleAutostart(next)}
          />
        </section>
      ) : null}

      {/* Engine Daemon Lifecycle & Local Reset */}
      <section id="settings-about" className="glass-panel w-full min-w-0 max-w-full scroll-mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[8px] p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.daemon")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {daemonRunning
              ? t(settings.language, "settings.daemonRunning")
              : t(settings.language, "settings.daemonStopped")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void (async () => {
                  try {
                    const dir = await daemonLogDir();
                    await openPath(dir);
                  } catch (err) {
                    onNotify("error", t(settings.language, "settings.logsOpenFailed"), errorText(err));
                  }
                })();
              }}
            >
              <IconFolder size={13} />
              <span>{t(settings.language, "settings.openLogs")}</span>
            </Button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={daemonBusy}
            onClick={() => void onRestartDaemon()}
          >
            <IconRefresh size={13} className={daemonBusy ? "animate-spin" : ""} />
            <span>{daemonRunning ? t(settings.language, "settings.restartDaemon") : t(settings.language, "settings.startDaemon")}</span>
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={!daemonRunning || daemonBusy}
            onClick={() => void onStopDaemon()}
          >
            <IconStop size={13} />
            <span>{t(settings.language, "settings.stopDaemon")}</span>
          </Button>
        </div>
      </section>

      <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-between gap-3 rounded-[8px] bg-surface-1 px-6 py-4">
        <div>
          <p className="text-sm font-medium text-foreground">{t(settings.language, "settings.reset")}</p>
          <p className="text-xs text-muted-foreground">
            {t(settings.language, "settings.resetHint")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onChange({
              ...defaultSettings,
              favorites: settings.favorites,
              recent: settings.recent,
              playlist: settings.playlist,
            });
            onNotify("info", t(settings.language, "settings.resetDone"));
          }}
        >{t(settings.language, "settings.resetButton")}</Button>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        {t(settings.language, "settings.version")}
        {appVersion ? ` v${appVersion}` : ""}
        {latestVersion ? (
          <> ·{" "}
            <button
              type="button"
              className="font-medium text-primary-ink hover:underline"
              onClick={() => void openUrl("https://github.com/5456SoDa/iris-rust-power-window-11/releases").catch(() => undefined)}
            >
              {t(settings.language, "settings.updateAvailable", { version: latestVersion })}
            </button>
          </>
        ) : null}
      </p>
      </div>
    </div>
  );
}
