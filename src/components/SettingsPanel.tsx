import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
  defaultAccentHex,
  defaultSettings,
  finishFor,
  finishPatch,
  isHexColour,
  type ManagerSettings,
  type ThemeMode,
  type WindowFinish,
} from "../settings";
import type { ExtensionStatus, ScaleMode } from "../types";
import { t, type Language, type TranslationKey } from "../i18n";
import { useUiStore } from "../store";
import { IconCheckCircle, IconFolder, IconKeyboard, IconLink, IconRefresh, IconStop } from "./ui/Icons";
import { Badge, Button, Field, SegmentedControl, Slider, Switch } from "./ui/Primitives";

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

const THEME_OPTIONS: { value: ThemeMode; labelKey: TranslationKey }[] = [
  { value: "system", labelKey: "settings.themeSystem" },
  { value: "light", labelKey: "settings.themeLight" },
  { value: "dark", labelKey: "settings.themeDark" },
];

const FINISH_OPTIONS: { value: WindowFinish; labelKey: TranslationKey }[] = [
  { value: "solid", labelKey: "settings.finishSolid" },
  { value: "frosted", labelKey: "settings.finishFrosted" },
  { value: "acrylic", labelKey: "settings.finishAcrylic" },
];

const SCALE_OPTIONS: { value: ScaleMode; labelKey: TranslationKey }[] = [
  { value: "fill", labelKey: "scale.fill" },
  { value: "fit", labelKey: "scale.fit" },
  { value: "stretch", labelKey: "scale.stretch" },
  { value: "center", labelKey: "scale.center" },
];

const GPU_OPTIONS: { value: ManagerSettings["gpuPreference"]; labelKey: TranslationKey }[] = [
  { value: "auto", labelKey: "settings.gpuAuto" },
  { value: "discrete", labelKey: "settings.gpuDiscrete" },
  { value: "integrated", labelKey: "settings.gpuIntegrated" },
];

const FPS_PRESETS: { label?: string; labelKey?: TranslationKey; value: string }[] = [
  { labelKey: "settings.uncapped", value: "" },
  { label: "30", value: "30" },
  { label: "60", value: "60" },
];

const BATTERY_PRESETS: { label?: string; labelKey?: TranslationKey; value: string }[] = [
  { label: "15 fps", value: "15" },
  { label: "24 fps", value: "24" },
  { label: "30 fps", value: "30" },
  { labelKey: "settings.same", value: "" },
];

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "th", label: "ไทย" },
];

const SECTION_CLASS =
  "scroll-mt-4 border-b border-border py-7 first:pt-0 last:border-b-0 last:pb-0";

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <header className="pb-2">
      <h2 className="font-display text-[length:var(--text-heading)] leading-[var(--lh-heading)] font-semibold text-foreground">
        {title}
      </h2>
      <p className="mt-1 text-[12.5px] leading-[var(--lh-caption)] text-muted-foreground">
        {description}
      </p>
    </header>
  );
}

function RowLabel({
  htmlFor,
  label,
}: {
  htmlFor?: string;
  label: string;
}) {
  if (htmlFor) {
    return (
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
        {label}
      </label>
    );
  }
  return <p className="text-sm font-medium text-foreground">{label}</p>;
}

function SettingRow({
  label,
  description,
  htmlFor,
  stacked = false,
  children,
}: {
  label: string;
  description?: string;
  htmlFor?: string;
  stacked?: boolean;
  children: ReactNode;
}) {
  if (stacked) {
    return (
      <div className="min-h-14 border-b border-border py-4 last:border-b-0">
        <RowLabel htmlFor={htmlFor} label={label} />
        {description ? (
          <p className="mt-0.5 text-[12.5px] leading-[var(--lh-caption)] text-muted-foreground">
            {description}
          </p>
        ) : null}
        <div className="mt-3 flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {children}
        </div>
      </div>
    );
  }
  return (
    <div className="flex min-h-14 flex-col gap-2.5 border-b border-border py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <RowLabel htmlFor={htmlFor} label={label} />
        {description ? (
          <p className="mt-0.5 text-[12.5px] leading-[var(--lh-caption)] text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
        {children}
      </div>
    </div>
  );
}

function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex min-h-14 items-center border-b border-border py-2 last:border-b-0">
      <Switch
        label={label}
        description={description}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}

function PresetButtons({
  options,
  value,
  language,
  onSelect,
}: {
  options: { label?: string; labelKey?: TranslationKey; value: string }[];
  value: string;
  language: Language;
  onSelect: (value: string) => void;
}) {
  return (
    <>
      {options.map((preset) => {
        const active = value === preset.value;
        return (
          <button
            key={preset.value}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(preset.value)}
            className={`inline-flex h-8 min-w-9 items-center justify-center rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium tabular-nums transition-colors ${
              active
                ? "border-primary bg-primary-tint text-primary-ink"
                : "border-border bg-surface-1 text-muted-foreground hover:text-foreground"
            }`}
          >
            {preset.labelKey ? t(language, preset.labelKey) : preset.label}
          </button>
        );
      })}
    </>
  );
}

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
  const language = settings.language;
  const isDark =
    settings.theme === "dark" ||
    (settings.theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const furisAccent = defaultAccentHex(isDark);
  const [pathDraft, setPathDraft] = useState(settings.libraryPath);
  const [accentDraft, setAccentDraft] = useState(settings.accentColor);
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [extStatus, setExtStatus] = useState<ExtensionStatus | null>(null);
  const [extBusy, setExtBusy] = useState(false);
  const [extError, setExtError] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const savedFirst = useRef(true);
  useEffect(() => {
    if (savedFirst.current) {
      savedFirst.current = false;
      return;
    }
    setShowSaved(true);
    const id = window.setTimeout(() => setShowSaved(false), 1000);
    return () => window.clearTimeout(id);
  }, [settings]);

  useEffect(() => {
    setPathDraft(settings.libraryPath);
  }, [settings.libraryPath]);

  useEffect(() => {
    setAccentDraft(settings.accentColor);
  }, [settings.accentColor]);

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
        next ? t(language, "settings.autoOn") : t(language, "settings.autoOff"),
        next ? t(language, "settings.autoOnHint") : undefined,
      );
    } catch (err) {
      onNotify("error", t(language, "settings.autoChangeFailed"), errorText(err));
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
        t(language, "settings.extUpdated"),
        status.needs_relogin
          ? t(language, "settings.extReloginHint")
          : t(language, "settings.extState", { state: status.state }),
      );
    } catch (err) {
      const msg = errorText(err);
      setExtError(msg);
      onNotify("error", t(language, "settings.extInstallFailed"), msg);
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
    onNotify("success", t(language, "settings.folderSaved"), trimmed);
  }

  const showGnome = Boolean(extStatus?.gnome);
  const navItems: { id: string; key: TranslationKey }[] = [
    { id: "settings-appearance", key: "settings.appearance" },
    { id: "settings-library", key: "settings.library" },
    { id: "settings-playback", key: "settings.playback" },
    { id: "settings-performance", key: "settings.performance" },
    ...(showGnome ? [{ id: "settings-gnome", key: "settings.gnome" as TranslationKey }] : []),
    { id: "settings-about", key: "settings.about" },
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
  }, [showGnome]);

  const finish = finishFor(settings);
  const accentInvalid = accentDraft.trim() !== "" && !isHexColour(accentDraft.trim());

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[960px] items-start gap-6 pb-6 pr-2">
      <nav
        aria-label={t(language, "page.settings.title")}
        className="sticky top-4 hidden w-[200px] shrink-0 flex-col gap-0.5 lg:flex"
      >
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={active ? "true" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setActiveSection(item.id);
                document.getElementById(item.id)?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }}
              className={`relative rounded-[var(--radius-sm)] py-2 pr-2 pl-3 text-[13px] font-medium transition-colors ${
                active
                  ? "text-foreground"
                  : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-primary"
                />
              ) : null}
              {t(language, item.key)}
            </a>
          );
        })}
        <p
          aria-live="polite"
          className={`mt-2 px-3 text-xs text-muted-foreground transition-opacity duration-[var(--dur-slow)] ${
            showSaved ? "opacity-100" : "opacity-0"
          }`}
        >
          {t(language, "settings.saved")}
        </p>
      </nav>

      <div className="min-w-0 max-w-[720px] flex-1">
        {/* Appearance */}
        <section id="settings-appearance" className={SECTION_CLASS}>
          <SectionHeading
            title={t(language, "settings.appearance")}
            description={t(language, "settings.appearanceHint")}
          />

          <SettingRow label={t(language, "settings.themeLabel")}>
            <SegmentedControl
              ariaLabel={t(language, "settings.themeLabel")}
              options={THEME_OPTIONS.map((option) => ({
                value: option.value,
                label: t(language, option.labelKey),
              }))}
              value={settings.theme}
              onChange={(theme) => patch({ theme })}
              size="md"
            />
          </SettingRow>

          <SettingRow
            label={t(language, "settings.language")}
            description={t(language, "settings.languageHint")}
          >
            <SegmentedControl
              ariaLabel={t(language, "settings.language")}
              options={LANGUAGE_OPTIONS}
              value={settings.language}
              onChange={(next) => patch({ language: next })}
              size="md"
            />
          </SettingRow>

          <SettingRow
            label={t(language, "settings.accent")}
            description={t(language, "settings.accentHint")}
            stacked
          >
            <div
              role="group"
              aria-label={t(language, "settings.accent")}
              className="flex flex-wrap items-center gap-1"
            >
              {ACCENT_PRESETS.map((preset) => {
                const active = settings.accentColor === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    title={preset.label}
                    aria-label={t(language, "settings.accentPreset", { name: preset.label })}
                    aria-pressed={active}
                    onClick={() => {
                      setAccentDraft(preset.value);
                      patch({ accentColor: preset.value });
                    }}
                    className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                      active
                        ? "border-foreground"
                        : "border-transparent hover:border-border-strong"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-5 rounded-full"
                      style={{
                        background: preset.value === "" ? furisAccent : preset.value,
                      }}
                    />
                  </button>
                );
              })}
            </div>
            <label
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              title={t(language, "settings.pickColour")}
            >
              <input
                type="color"
                aria-label={t(language, "settings.customAccent")}
                value={isHexColour(settings.accentColor) ? settings.accentColor : furisAccent}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  setAccentDraft(next);
                  patch({ accentColor: next });
                }}
                className="size-4 cursor-pointer border-0 bg-transparent p-0"
              />
              {t(language, "settings.custom")}
            </label>
            <input
              type="text"
              aria-label={t(language, "settings.customAccent")}
              aria-invalid={accentInvalid || undefined}
              value={accentDraft}
              placeholder={furisAccent}
              spellCheck={false}
              maxLength={7}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setAccentDraft(value);
                const trimmed = value.trim();
                if (trimmed === "" || isHexColour(trimmed)) {
                  patch({ accentColor: trimmed });
                }
              }}
              onBlur={() => {
                if (accentInvalid) setAccentDraft(settings.accentColor);
              }}
              className={`h-8 w-[104px] rounded-[var(--radius-sm)] border bg-input px-2.5 font-mono text-xs text-foreground ${
                accentInvalid ? "border-destructive" : "border-border"
              }`}
            />
          </SettingRow>

          <SettingRow
            label={t(language, "settings.windowFinish")}
            description={t(language, "settings.glassHint")}
          >
            <SegmentedControl
              ariaLabel={t(language, "settings.windowFinish")}
              options={FINISH_OPTIONS.map((option) => ({
                value: option.value,
                label: t(language, option.labelKey),
              }))}
              value={finish}
              onChange={(next) => patch(finishPatch(next))}
              size="md"
            />
          </SettingRow>

          {finish !== "solid" ? (
            <SettingRow label={t(language, "settings.glassOpacity")}>
              <div className="w-full sm:w-56 [&_label]:sr-only">
                <Slider
                  label={t(language, "settings.glassOpacity")}
                  value={Math.min(0.85, Math.max(0.15, settings.glassOpacity))}
                  min={0.15}
                  max={0.85}
                  step={0.01}
                  onChange={(glassOpacity) =>
                    patch({ glassOpacity: Math.min(0.85, Math.max(0.15, glassOpacity)) })
                  }
                  format={(value) => `${Math.round(value * 100)}%`}
                />
              </div>
            </SettingRow>
          ) : null}

          <SwitchRow
            label={t(language, "settings.tintWithWallpaper")}
            description={t(language, "settings.tintWithWallpaperHint")}
            checked={settings.tintWithWallpaper}
            onChange={(tintWithWallpaper) => patch({ tintWithWallpaper })}
          />
        </section>

        {/* Library */}
        <section id="settings-library" className={SECTION_CLASS}>
          <SectionHeading
            title={t(language, "settings.library")}
            description={t(language, "settings.libraryHint")}
          />
          <SettingRow
            label={t(language, "settings.libraryDir")}
            description={t(language, "settings.libraryPlaceholder")}
            htmlFor="settings-library-path"
            stacked
          >
            <input
              id="settings-library-path"
              value={pathDraft}
              placeholder={t(language, "settings.libraryPlaceholder")}
              onChange={(event) => setPathDraft(event.currentTarget.value)}
              onBlur={(event) => commitPath(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              spellCheck={false}
              className="h-9 min-w-0 flex-[1_1_220px] rounded-[var(--radius-sm)] border border-border bg-input px-3 font-mono text-xs text-foreground"
            />
            <Button
              variant="primary"
              size="md"
              onClick={async () => {
                try {
                  const picked = await openFolderDialog({
                    directory: true,
                    multiple: false,
                    title: t(language, "settings.chooseFolder"),
                    defaultPath: settings.libraryPath || undefined,
                  });
                  if (typeof picked !== "string" || !picked) return;
                  setPathDraft(picked);
                  patch({ libraryPath: picked });
                  onNotify("success", t(language, "settings.librarySaved"), picked);
                } catch (err) {
                  onNotify("error", t(language, "settings.folderPickerFailed"), errorText(err));
                }
              }}
            >
              <IconFolder size={14} />
              <span>{t(language, "settings.browse")}</span>
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={async () => {
                try {
                  const def = await defaultLibraryPath();
                  setPathDraft(def);
                  patch({ libraryPath: def });
                  onNotify("info", t(language, "settings.defaultRestored"), def);
                } catch (err) {
                  onNotify("error", t(language, "settings.defaultQueryFailed"), errorText(err));
                }
              }}
            >
              {t(language, "settings.detectDefault")}
            </Button>
          </SettingRow>
        </section>

        {/* Playback */}
        <section id="settings-playback" className={SECTION_CLASS}>
          <SectionHeading
            title={t(language, "settings.playback")}
            description={t(language, "settings.playbackHint")}
          />

          <SettingRow label={t(language, "settings.defaultScaling")}>
            <SegmentedControl
              ariaLabel={t(language, "settings.scaleAria")}
              options={SCALE_OPTIONS.map((option) => ({
                value: option.value,
                label: t(language, option.labelKey),
              }))}
              value={settings.scale}
              onChange={(scale) => patch({ scale })}
              size="md"
            />
          </SettingRow>

          <SettingRow
            label={t(language, "settings.rateLabel")}
            description={t(language, "settings.rateAria")}
          >
            <div className="w-full sm:w-56 [&_label]:sr-only">
              <Slider
                label={t(language, "settings.rateAria")}
                value={Math.min(2, Math.max(0.25, settings.rate))}
                min={0.25}
                max={2}
                step={0.25}
                onChange={(rate) => patch({ rate })}
                format={(value) => `${value}×`}
              />
            </div>
          </SettingRow>

          <SettingRow
            label={t(language, "settings.volumeLabel")}
            description={t(language, "settings.volumeAria")}
          >
            <div className="w-full sm:w-56 [&_label]:sr-only">
              <Slider
                label={t(language, "settings.volumeAria")}
                value={settings.volume}
                min={0}
                max={1}
                step={0.05}
                disabled={settings.muted}
                onChange={(volume) => patch({ volume })}
                format={(value) =>
                  settings.muted ? t(language, "settings.muted") : `${Math.round(value * 100)}%`
                }
              />
            </div>
          </SettingRow>

          <SwitchRow
            label={t(language, "settings.mute")}
            description={t(language, "settings.muteHint")}
            checked={settings.muted}
            onChange={(muted) => patch({ muted })}
          />
          <SwitchRow
            label={t(language, "settings.loop")}
            description={t(language, "settings.loopHint")}
            checked={settings.looping}
            onChange={(looping) => patch({ looping })}
          />
          <SwitchRow
            label={t(language, "settings.audioReactive")}
            description={t(language, "settings.audioReactiveHint")}
            checked={settings.audioReactive}
            onChange={(audioReactive) => patch({ audioReactive })}
          />
          <SwitchRow
            label={t(language, "settings.reactToMouse")}
            description={t(language, "settings.reactToMouseHint")}
            checked={settings.reactToMouse}
            onChange={(reactToMouse) => patch({ reactToMouse })}
          />

          <div className="border-b border-border py-4 last:border-b-0">
            <p className="text-[12.5px] leading-[var(--lh-caption)] text-muted-foreground">
              {t(language, "settings.codecHint")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void openUrl("https://apps.microsoft.com/detail/9n4d0msmp0pt").catch(
                    () => undefined,
                  )
                }
              >
                {t(language, "settings.installVp9")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void openUrl("https://apps.microsoft.com/detail/9mvzqvxjbq9v").catch(
                    () => undefined,
                  )
                }
              >
                {t(language, "settings.installAv1")}
              </Button>
            </div>
          </div>
        </section>

        {/* Performance */}
        <section id="settings-performance" className={SECTION_CLASS}>
          <SectionHeading
            title={t(language, "settings.performance")}
            description={t(language, "settings.performanceHint")}
          />

          <div className="border-b border-border py-4 last:border-b-0">
            <Field
              id="settings-fps-cap"
              label={t(language, "settings.fpsCapLabel")}
              hint={t(language, "settings.fpsCapHint")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="settings-fps-cap"
                  inputMode="numeric"
                  value={settings.fpsCap}
                  placeholder={t(language, "settings.uncapped")}
                  onChange={(event) => patch({ fpsCap: event.currentTarget.value })}
                  className="h-9 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 font-mono text-xs tabular-nums text-foreground"
                />
                <PresetButtons
                  options={FPS_PRESETS}
                  value={settings.fpsCap}
                  language={language}
                  onSelect={(fpsCap) => patch({ fpsCap })}
                />
              </div>
            </Field>
          </div>

          <div className="border-b border-border py-4 last:border-b-0">
            <Field
              id="settings-battery-fps"
              label={t(language, "settings.batteryFps")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="settings-battery-fps"
                  inputMode="numeric"
                  value={settings.batteryFps}
                  placeholder={t(language, "settings.same")}
                  onChange={(event) => patch({ batteryFps: event.currentTarget.value })}
                  className="h-9 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 font-mono text-xs tabular-nums text-foreground"
                />
                <PresetButtons
                  options={BATTERY_PRESETS}
                  value={settings.batteryFps}
                  language={language}
                  onSelect={(batteryFps) => patch({ batteryFps })}
                />
              </div>
            </Field>
          </div>

          <SettingRow
            label={t(language, "settings.renderScale")}
            description={t(language, "settings.renderScaleHint")}
          >
            <div className="w-full sm:w-56 [&_label]:sr-only">
              <Slider
                label={t(language, "settings.renderScale")}
                value={Math.min(1, Math.max(0.5, settings.renderScale))}
                min={0.5}
                max={1}
                step={0.05}
                onChange={(renderScale) => patch({ renderScale })}
                format={(value) => `${Math.round(value * 100)}%`}
              />
            </div>
          </SettingRow>

          <SwitchRow
            label={t(language, "settings.batteryStatic")}
            description={t(language, "settings.batteryStaticHint")}
            checked={settings.batteryStatic}
            onChange={(batteryStatic) => patch({ batteryStatic })}
          />

          <SettingRow
            label={t(language, "settings.gpu")}
            description={t(language, "settings.gpuHint")}
          >
            <SegmentedControl
              ariaLabel={t(language, "settings.gpuAria")}
              options={GPU_OPTIONS.map((option) => ({
                value: option.value,
                label: t(language, option.labelKey),
              }))}
              value={settings.gpuPreference}
              onChange={(gpuPreference) => patch({ gpuPreference })}
              size="md"
            />
          </SettingRow>

          <SwitchRow
            label={t(language, "settings.pauseFullscreen")}
            description={t(language, "settings.pauseFullscreenHint")}
            checked={settings.pauseOnFullscreen}
            onChange={(pauseOnFullscreen) => patch({ pauseOnFullscreen })}
          />
          <SwitchRow
            label={t(language, "settings.pauseGame")}
            description={t(language, "settings.pauseGameHint")}
            checked={settings.pauseOnGame}
            onChange={(pauseOnGame) => patch({ pauseOnGame })}
          />
        </section>

        {/* GNOME Shell Wayland Extension Integration. Linux + GNOME only: the
            section is hidden everywhere else, including Windows. */}
        {extStatus?.gnome ? (
          <section id="settings-gnome" className={SECTION_CLASS}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <SectionHeading
                title={t(language, "settings.gnome")}
                description={t(language, "settings.gnomeHint")}
              />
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
                  {extStatus.gnome
                    ? extStatus.state
                    : t(language, "settings.extNotGnome")}
                </Badge>
              ) : null}
            </div>

            {extError ? (
              <p className="border-b border-border py-4 text-xs text-destructive">{extError}</p>
            ) : extStatus ? (
              <div>
                <div className="grid gap-3 border-b border-border py-4 sm:grid-cols-3">
                  <div>
                    <span className="text-[12.5px] text-muted-foreground">
                      {t(language, "settings.extInstalled")}
                    </span>
                    <p className="mt-0.5 font-mono text-xs font-medium tabular-nums text-foreground">
                      {extStatus.installed_version !== null
                        ? `v${extStatus.installed_version}`
                        : t(language, "settings.extNotInstalled")}
                    </p>
                  </div>
                  <div>
                    <span className="text-[12.5px] text-muted-foreground">
                      {t(language, "settings.extBundled")}
                    </span>
                    <p className="mt-0.5 font-mono text-xs font-medium tabular-nums text-foreground">
                      v{extStatus.bundled_version}
                    </p>
                  </div>
                  <div>
                    <span className="text-[12.5px] text-muted-foreground">
                      {t(language, "settings.extStatus")}
                    </span>
                    <p className="mt-0.5 text-xs font-medium text-foreground">
                      {extStatus.needs_relogin
                        ? t(language, "settings.extRelogin")
                        : extStatus.installed
                          ? extStatus.state
                          : t(language, "settings.extMissing")}
                    </p>
                  </div>
                </div>

                <div className="border-b border-border py-3">
                  <p className="break-all font-mono text-xs text-muted-foreground">
                    {extStatus.path}
                  </p>
                  {extStatus.detail ? (
                    <p className="mt-2 text-[12.5px] text-muted-foreground">
                      {extStatus.detail}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="border-b border-border py-4 text-xs text-muted-foreground">
                {t(language, "settings.extChecking")}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-4">
              <Button
                variant="primary"
                size="md"
                disabled={extBusy}
                onClick={() => void onInstallExtension()}
              >
                <IconCheckCircle size={14} />
                <span>
                  {extBusy
                    ? t(language, "settings.extInstalling")
                    : extStatus?.installed
                      ? t(language, "settings.extReinstall")
                      : t(language, "settings.extInstall")}
                </span>
              </Button>
              <Button
                variant="outline"
                size="md"
                disabled={extBusy}
                onClick={() => void refreshExtension()}
              >
                <IconRefresh size={14} />
                <span>{t(language, "settings.extRefresh")}</span>
              </Button>
            </div>
          </section>
        ) : null}

        {/* About */}
        <section id="settings-about" className={SECTION_CLASS}>
          <SectionHeading
            title={t(language, "settings.about")}
            description={t(language, "settings.aboutHint")}
          />

          <SettingRow label={t(language, "settings.version")}>
            <span className="font-mono text-xs tabular-nums text-foreground">
              {appVersion ? `v${appVersion}` : "—"}
            </span>
            {latestVersion ? (
              <button
                type="button"
                className="inline-flex min-h-8 items-center text-xs font-medium text-primary-ink hover:underline"
                onClick={() =>
                  void openUrl(
                    "https://github.com/5456SoDa/Furis-Wallpaper/releases",
                  ).catch(() => undefined)
                }
              >
                {t(language, "settings.updateAvailable", { version: latestVersion })}
              </button>
            ) : null}
          </SettingRow>

          <SwitchRow
            label={t(language, "settings.checkUpdates")}
            description={t(language, "settings.checkUpdatesHint")}
            checked={settings.checkForUpdates}
            onChange={(checkForUpdates) => patch({ checkForUpdates })}
          />

          <SettingRow
            label={t(language, "settings.shortcuts")}
            description={t(language, "sc.a7")}
          >
            <Button
              variant="outline"
              size="md"
              onClick={() => useUiStore.getState().setShortcutsOpen(true)}
            >
              <IconKeyboard size={14} />
              <span>{t(language, "lib.open")}</span>
            </Button>
          </SettingRow>

          <SettingRow
            label={t(language, "settings.github")}
            description="github.com/5456SoDa/Furis-Wallpaper"
          >
            <Button
              variant="outline"
              size="md"
              onClick={() =>
                void openUrl("https://github.com/5456SoDa/Furis-Wallpaper").catch(
                  () => undefined,
                )
              }
            >
              <IconLink size={14} />
              <span>{t(language, "lib.open")}</span>
            </Button>
          </SettingRow>

          {autostart !== null ? (
            <SwitchRow
              label={t(language, "settings.autostartOn")}
              description={
                autostart
                  ? t(language, "settings.autoListed")
                  : t(language, "settings.autoOffHint")
              }
              checked={autostart}
              disabled={autostartBusy}
              onChange={(next) => void onToggleAutostart(next)}
            />
          ) : null}

          <SettingRow label={t(language, "settings.openLogs")}>
            <Button
              variant="outline"
              size="md"
              onClick={() => {
                void (async () => {
                  try {
                    const dir = await daemonLogDir();
                    await openPath(dir);
                  } catch (err) {
                    onNotify("error", t(language, "settings.logsOpenFailed"), errorText(err));
                  }
                })();
              }}
            >
              <IconFolder size={14} />
              <span>{t(language, "settings.openLogs")}</span>
            </Button>
          </SettingRow>

          <SettingRow
            label={t(language, "settings.daemon")}
            description={
              daemonRunning
                ? t(language, "settings.daemonRunning")
                : t(language, "settings.daemonStopped")
            }
          >
            <Button
              variant="secondary"
              size="md"
              disabled={daemonBusy}
              onClick={() => void onRestartDaemon()}
            >
              <IconRefresh size={14} className={daemonBusy ? "animate-spin" : ""} />
              <span>
                {daemonRunning
                  ? t(language, "settings.restartDaemon")
                  : t(language, "settings.startDaemon")}
              </span>
            </Button>
            <Button
              variant="destructive"
              size="md"
              disabled={!daemonRunning || daemonBusy}
              onClick={() => void onStopDaemon()}
            >
              <IconStop size={14} />
              <span>{t(language, "settings.stopDaemon")}</span>
            </Button>
          </SettingRow>

          <SettingRow
            label={t(language, "settings.reset")}
            description={t(language, "settings.resetHint")}
          >
            <Button
              variant="outline"
              size="md"
              onClick={() => {
                onChange({
                  ...defaultSettings,
                  favorites: settings.favorites,
                  recent: settings.recent,
                  playlist: settings.playlist,
                });
                onNotify("info", t(language, "settings.resetDone"));
              }}
            >
              {t(language, "settings.resetButton")}
            </Button>
          </SettingRow>
        </section>
      </div>
    </div>
  );
}
