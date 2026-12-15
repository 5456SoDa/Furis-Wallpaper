/** True when a workshop catalog URL was set at build time. */
export const WORKSHOP_ENABLED = String(import.meta.env.VITE_WORKSHOP_CATALOG_URL ?? "").trim().length > 0;

/** Folder containing `path`, keeping the path's own separator style. */
export function parentDir(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return "";
  if (cut === 0) return trimmed.slice(0, 1);
  return trimmed.slice(0, cut);
}
