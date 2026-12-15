import { useMemo, useState, type FormEvent } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import { errorText, importMediaUrl, inspectPackage } from "../api";
import type { Inspection } from "../types";
import { formatBytes, kindLabel } from "../types";
import { parentDir } from "../workshop";
import {
  IconCheck,
  IconCheckCircle,
  IconClose,
  IconFolder,
  IconKind,
  IconLink,
  IconPlay,
} from "./ui/Icons";
import { Badge, Button, Field } from "./ui/Primitives";
import { t, type Language } from "../i18n";

interface ImportLinkProps {
  language: Language;
  onImported: (inspection: Inspection) => void;
  onApplyImported: (inspection: Inspection) => void;
}

export function ImportLink({ language, onImported, onApplyImported }: ImportLinkProps) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ inspection: Inspection; bytes: number } | null>(null);

  const clientWarning = useMemo(() => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") {
        return t(language, "imp.warnHttps");
      }
      if (parsed.username || parsed.password) {
        return t(language, "imp.warnCreds");
      }
      return null;
    } catch {
      return t(language, "imp.warnComplete");
    }
  }, [url, language]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError(t(language, "imp.paste"));
      return;
    }
    if (clientWarning) {
      setError(clientWarning);
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const saved = await importMediaUrl(trimmed);
      const inspection = await inspectPackage(saved.path);
      setResult({ inspection, bytes: saved.bytes });
      onImported(inspection);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function openFolder() {
    if (!result) return;
    const dir = parentDir(result.inspection.path);
    if (!dir) return;
    try {
      await openPath(dir);
    } catch {
      // Best effort: the OS opener may be unavailable.
    }
  }

  const rows: { ok: boolean; text: string; mono?: string }[] = [
    { ok: true, text: t(language, "import.formats") },
    { ok: true, text: t(language, "imp.warnHttps") },
    { ok: true, text: t(language, "import.maxSize") },
    { ok: false, text: t(language, "imp.req3") },
    {
      ok: true,
      text: `${t(language, "imp.hint")} `,
      mono: `${t(language, "imp.folder")}.`,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl pb-8">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
        <form
          onSubmit={(event) => void onSubmit(event)}
          className="min-w-0 space-y-5 rounded-[var(--radius-lg)] border border-border bg-surface-1 p-5 sm:p-6"
        >
          <div>
            <h2 className="font-display text-[length:var(--text-title)] leading-[var(--lh-title)] font-semibold text-foreground">
              {t(language, "imp.title")}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              {t(language, "imp.hint")}{" "}
              <span className="font-mono text-foreground">{t(language, "imp.folder")}</span>.
            </p>
          </div>

          <div>
            <Field id="import-media-url" label={t(language, "imp.label")}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <IconLink
                    size={16}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    id="import-media-url"
                    type="url"
                    value={url}
                    placeholder={t(language, "imp.placeholder")}
                    onChange={(event) => {
                      setUrl(event.currentTarget.value);
                      if (error) setError(null);
                    }}
                    spellCheck={false}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "import-media-url-error" : undefined}
                    className="h-10 w-full rounded-[var(--radius-md)] border border-border bg-input pr-3 pl-9 font-mono text-xs text-foreground placeholder:text-muted-foreground"
                  />
                </div>
                <Button type="submit" variant="primary" size="lg" disabled={busy}>
                  {busy ? t(language, "imp.downloading") : t(language, "imp.download")}
                </Button>
              </div>
            </Field>

            {clientWarning && url.trim().length > 0 && !error ? (
              <p className="mt-1.5 text-xs text-warning">{clientWarning}</p>
            ) : null}
            {error ? (
              <p
                id="import-media-url-error"
                role="alert"
                className="mt-1.5 text-xs text-destructive"
              >
                {error}
              </p>
            ) : null}
          </div>

          {result ? (
            <section className="rounded-[var(--radius-md)] border border-border bg-surface-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13px] font-medium text-success">
                  <IconCheckCircle size={16} />
                  {t(language, "imp.saved")}
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {formatBytes(result.bytes)}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Badge tone="accent">
                    <IconKind kind={result.inspection.kind} size={13} />
                    {kindLabel(result.inspection.kind, language)}
                  </Badge>
                  <h3
                    className="mt-2 truncate text-sm font-semibold text-foreground"
                    title={result.inspection.title}
                  >
                    {result.inspection.title}
                  </h3>
                  <p
                    className="mt-0.5 truncate font-mono text-xs text-muted-foreground"
                    title={result.inspection.path}
                  >
                    {result.inspection.path}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => void openFolder()}>
                    <IconFolder size={14} />
                    <span>{t(language, "lib.openFolderRow")}</span>
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onApplyImported(result.inspection)}
                  >
                    <IconPlay size={13} />
                    <span>{t(language, "imp.applyNow")}</span>
                  </Button>
                </div>
              </div>
            </section>
          ) : null}
        </form>

        <aside className="min-w-0">
          <section className="rounded-[var(--radius-lg)] border border-border bg-surface-1 p-5">
            <h2 className="text-[15px] font-semibold text-foreground">
              {t(language, "import.whatWorks")}
            </h2>
            <ul className="mt-3 space-y-3">
              {rows.map((row, index) => (
                <li key={index} className="flex items-start gap-2.5">
                  <span
                    className={`mt-0.5 shrink-0 ${row.ok ? "text-success" : "text-destructive"}`}
                  >
                    {row.ok ? <IconCheck size={15} /> : <IconClose size={15} />}
                  </span>
                  <p className="min-w-0 flex-1 text-[13px] leading-relaxed break-words text-muted-foreground">
                    {row.text}
                    {row.mono ? <span className="font-mono text-foreground">{row.mono}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
