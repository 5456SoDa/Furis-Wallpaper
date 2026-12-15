export type FpsParse = { ok: true; value: number | null } | { ok: false };

/** Parse the optional frame-rate cap field. Empty means uncapped. */
export function parseOptionalFps(value: string): FpsParse {
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) return { ok: false };
  return { ok: true, value: parsed };
}
