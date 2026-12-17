/** Folder containing `path`, keeping the path's own separator style. */
export function parentDir(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return "";
  if (cut === 0) return trimmed.slice(0, 1);
  return trimmed.slice(0, cut);
}
