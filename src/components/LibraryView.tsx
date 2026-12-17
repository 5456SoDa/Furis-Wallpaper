import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import {
  allowMediaPath,
  defaultLibraryPath,
  errorText,
  inspectPackage,
  libraryThumbnails,
  listLibrary,
} from "../api";
import type { LibraryViewMode, SavedWallpaper } from "../settings";
import { t, type Language, type TranslationKey } from "../i18n";
import type { Inspection, LibraryEntry, WallpaperStatus } from "../types";
import { isPlayableKind, kindLabel, wallpaperDisplayTitle } from "../types";
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconFolder,
  IconFolderUp,
  IconKind,
  IconLibrary,
  IconList,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSlideshow,
  IconStar,
} from "./ui/Icons";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  IconButton,
  Kbd,
  SegmentedControl,
} from "./ui/Primitives";
import { WorkshopView } from "./WorkshopView";
import { parentDir } from "../workshop";

interface LibraryViewProps {
  language: Language;
  selectedPath: string | null;
  initialPath: string;
  /** False until settings have been read from storage; the first folder
   * load must wait for it or a saved library path is replaced by the default. */
  ready?: boolean;
  favorites: SavedWallpaper[];
  activeWallpapers: WallpaperStatus[];
  viewMode: LibraryViewMode;
  onChangeViewMode: (mode: LibraryViewMode) => void;
  onInspect: (inspection: Inspection) => void;
  onApplyEntry: (entry: LibraryEntry) => void;
  onToggleFavorite: (entry: LibraryEntry) => void;
  onAddToPlaylist?: (entry: LibraryEntry) => void;
  onStartSlideshow: (items: LibraryEntry[], everySeconds: number) => void;
  onFolderChange?: (path: string) => void;
  onAdd?: () => void;
  applyPending: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  /** Bumped by the window drop handler after it copied files here. */
  refreshKey?: number;
}

type KindFilter = "all" | "package" | "scene" | "video" | "image" | "favorites";
type SortMode = "folders" | "name" | "kind";

const FILTER_ORDER: { value: KindFilter; labelKey: TranslationKey }[] = [
  { value: "all", labelKey: "lib.filterAll" },
  { value: "video", labelKey: "lib.filterVideos" },
  { value: "image", labelKey: "lib.filterImages" },
  { value: "scene", labelKey: "lib.filterScenes" },
  { value: "package", labelKey: "lib.filterPackages" },
  { value: "favorites", labelKey: "lib.filterFavorites" },
];

const GRID_GAP = 16;
const GRID_MIN_CARD = 236;
const LIST_ROW_HEIGHT = 56;

const KIND_WORDS: Record<string, string> = {
  video: "Video",
  image: "Image",
  package: "Package",
  scene: "Scene",
};

function buildBreadcrumbs(path: string): { label: string; path: string }[] {
  if (!path) return [];
  if (path.startsWith("/")) {
    const parts = path.split("/").filter(Boolean);
    const crumbs: { label: string; path: string }[] = [{ label: "/", path: "/" }];
    let acc = "";
    for (const part of parts) {
      acc += `/${part}`;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs.slice(-4);
  }
  const normalized = path.replace(/\//g, "\\");
  const parts = normalized.split("\\").filter(Boolean);
  const crumbs: { label: string; path: string }[] = [];
  let acc = "";
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    acc = i === 0 ? `${part}\\` : `${acc.replace(/\\$/, "")}\\${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs.slice(-4);
}

function folderItemCount(meta: string): number | null {
  const match = meta.trim().match(/^(\d+)\b/);
  if (!match) return null;
  const value = Number.parseInt(match[1]!, 10);
  return Number.isFinite(value) ? value : null;
}

function mediaExtension(entry: LibraryEntry): string {
  const match =
    entry.path.match(/\.([a-z0-9]{2,5})$/i) ?? entry.name.match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1]!.toUpperCase() : "";
}

/**
 * Card meta line. The backend sends `0:32 · 90 MB` for videos and
 * `Image · 2 MB` for images; resolution is not known here, so we show the
 * format from the file extension plus the honest duration/size parts only.
 */
function cardMeta(entry: LibraryEntry, language: Language): string {
  const kindWord = KIND_WORDS[entry.kind];
  const localizedKind = kindLabel(entry.kind, language);
  const parts = entry.meta
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part === kindWord ? localizedKind : part));
  if (entry.kind === "video" || entry.kind === "image") {
    const ext = mediaExtension(entry);
    const rest = parts.filter((part) => part !== localizedKind && part !== kindWord);
    const combined = [ext, ...rest].filter(Boolean);
    return combined.length > 0 ? combined.join(" · ") : localizedKind;
  }
  return parts.length > 0 ? parts.join(" · ") : localizedKind;
}

function isMonoMeta(entry: LibraryEntry): boolean {
  return entry.kind === "video" || entry.kind === "image";
}

function RowAction({
  label,
  title,
  primary = false,
  active = false,
  pressed,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  title?: string;
  primary?: boolean;
  active?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] disabled:opacity-45 ${
        primary
          ? "bg-primary text-primary-foreground hover:bg-primary-hover"
          : active
            ? "text-warning hover:bg-surface-2"
            : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * One still frame from a video file.
 *
 * WebView2 decodes only the metadata and the single seeked frame, then the
 * element stays paused, so a card shows what the file contains without a
 * decoder running in the background. A file that cannot be read falls back to
 * the plain type icon.
 */
function VideoThumb({ path, name, language }: { path: string; name: string; language: Language }) {
  const [failed, setFailed] = useState(false);
  const src = useMemo(() => {
    try {
      return convertFileSrc(path);
    } catch {
      return "";
    }
  }, [path]);

  if (!src || failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
        <IconKind kind="video" size={26} />
        <span className="text-xs font-medium">{t(language, "lib.video")}</span>
      </div>
    );
  }

  return (
    <video
      src={`${src}#t=0.5`}
      aria-label={name}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={(event) => {
        const video = event.currentTarget;
        const half = Number.isFinite(video.duration) ? video.duration / 2 : 0.5;
        const target = Math.min(0.5, half);
        if (target > 0) {
          try {
            video.currentTime = target;
          } catch {
            // The first frame is enough when seeking is refused.
          }
        }
      }}
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-[var(--dur-slow)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
    />
  );
}

export function LibraryView({
  language,
  selectedPath,
  initialPath,
  ready = true,
  favorites,
  activeWallpapers,
  viewMode,
  onChangeViewMode,
  onInspect,
  onApplyEntry,
  onToggleFavorite,
  onAddToPlaylist,
  onStartSlideshow,
  onFolderChange,
  applyPending,
  searchInputRef,
  refreshKey = 0,
}: LibraryViewProps) {
  const [showWorkshop, setShowWorkshop] = useState(false);
  const [folder, setFolder] = useState(initialPath);
  const [pathInput, setPathInput] = useState(initialPath);
  const [editingPath, setEditingPath] = useState(false);
  const [parentFolder, setParentFolder] = useState<string | null>(null);
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<KindFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("folders");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [slideshowMode, setSlideshowMode] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [lastPickedPath, setLastPickedPath] = useState<string | null>(null);
  const [slideInterval, setSlideInterval] = useState("5");
  const [slideUnit, setSlideUnit] = useState<"seconds" | "minutes">("minutes");

  const favoriteSet = useMemo(
    () => new Set(favorites.map((item) => item.path)),
    [favorites],
  );
  const activePathSet = useMemo(() => {
    const paths = new Set<string>();
    for (const row of activeWallpapers) {
      paths.add(row.id.startsWith("local:") ? row.id.slice(6) : row.id);
    }
    return paths;
  }, [activeWallpapers]);

  const thumbsRef = useRef(thumbs);
  thumbsRef.current = thumbs;

  const hydrateThumbs = useCallback(async (items: LibraryEntry[], reset: boolean) => {
    const imagePaths = items
      .filter(
        (entry) =>
          (entry.kind === "image" || entry.kind === "video") &&
          (reset || !thumbsRef.current[entry.path]),
      )
      .map((entry) => entry.path);
    if (reset) {
      const nextThumbs: Record<string, string> = {};
      for (let i = 0; i < Math.min(imagePaths.length, 96); i += 48) {
        const chunk = imagePaths.slice(i, i + 48);
        if (chunk.length === 0) break;
        try {
          const loaded = await libraryThumbnails(chunk);
          for (const row of loaded) {
            if (row.preview_data_url) nextThumbs[row.path] = row.preview_data_url;
          }
        } catch {
          // Non-fatal thumbnail decode failures leave icon fallback cleanly.
        }
      }
      setThumbs(nextThumbs);
    } else if (imagePaths.length > 0) {
      try {
        const loaded = await libraryThumbnails(imagePaths.slice(0, 48));
        setThumbs((prev) => {
          const next = { ...prev };
          for (const row of loaded) {
            if (row.preview_data_url) next[row.path] = row.preview_data_url;
          }
          return next;
        });
      } catch {
        // Ignore single failures.
      }
    }

    const richAssets = items
      .filter(
        (entry) =>
          (entry.kind === "package" || entry.kind === "scene") &&
          (reset || !thumbsRef.current[entry.path]),
      )
      .slice(0, 16);
    if (richAssets.length > 0) {
      let cursor = 0;
      const worker = async () => {
        while (cursor < richAssets.length) {
          const current = richAssets[cursor++];
          if (!current || (!reset && thumbsRef.current[current.path])) continue;
          try {
            const info = await inspectPackage(current.path);
            if (info.preview_data_url) {
              setThumbs((prev) => ({
                ...prev,
                [current.path]: info.preview_data_url!,
              }));
            }
          } catch {
            // Skip unreadable packages silently.
          }
        }
      };
      void Promise.all([worker(), worker(), worker()]);
    }
  }, []);

  // Only the first load uses `initialPath`. Later updates come from this view
  // saving the folder it just opened, and must not reopen it.
  const startedRef = useRef(false);
  // Opens can overlap (refresh + browse + breadcrumb); only the newest one
  // may write entries, error, or loading state.
  const openSeqRef = useRef(0);

  const openFolder = useCallback(
    async (targetPath: string, remember = true) => {
      const seq = ++openSeqRef.current;
      setLoading(true);
      setError(null);
      setPicked([]);
      setLastPickedPath(null);
      try {
        const resolvedPath = targetPath.trim() || (await defaultLibraryPath());
        const listing = await listLibrary(resolvedPath);
        if (seq !== openSeqRef.current) return;
        // Let the asset protocol read this exact folder (video thumbs,
        // inspector media). Outside the user-picked folder, the static
        // scope in tauri.conf.json still applies.
        allowMediaPath(listing.path).catch(() => {
          // Preview falls back to the type icon / data URL; listing works.
        });
        setFolder(listing.path);
        setPathInput(listing.path);
        setParentFolder(listing.parent);
        setEntries(listing.entries);
        setTruncated(Boolean(listing.truncated));
        if (remember) onFolderChange?.(listing.path);
        await hydrateThumbs(listing.entries, true);
      } catch (err) {
        if (seq === openSeqRef.current) setError(errorText(err));
      } finally {
        if (seq === openSeqRef.current) setLoading(false);
      }
    },
    [hydrateThumbs, onFolderChange],
  );

  useEffect(() => {
    if (!ready || startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        const startPath = initialPath.trim() || (await defaultLibraryPath());
        await openFolder(startPath, false);
      } catch (err) {
        setError(errorText(err));
        setLoading(false);
      }
    })();
  }, [ready, initialPath, openFolder]);

  useEffect(() => {
    if (!refreshKey) return;
    void openFolder(folder, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function browseFolder() {
    try {
      const pickedFolder = await openFolderDialog({
        directory: true,
        multiple: false,
        title: t(language, "lib.chooseFolder"),
        defaultPath: folder || undefined,
      });
      if (typeof pickedFolder !== "string" || !pickedFolder) return;
      setFilter("all");
      setEditingPath(false);
      await openFolder(pickedFolder);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function openDefaultFolder() {
    try {
      setFilter("all");
      const def = await defaultLibraryPath();
      await openFolder(def);
    } catch (err) {
      setError(errorText(err));
    }
  }

  // Hydrate thumbnails for cross-folder favorites when viewing Favorites tab
  useEffect(() => {
    if (filter !== "favorites" || favorites.length === 0) return;
    const favEntries: LibraryEntry[] = favorites.map((item) => ({
      path: item.path,
      name: item.title,
      kind: item.kind,
      meta: "",
    }));
    void hydrateThumbs(favEntries, false);
  }, [filter, favorites, hydrateThumbs]);

  const counts = useMemo(() => {
    const tally: Record<KindFilter, number> = {
      all: entries.length,
      package: 0,
      scene: 0,
      video: 0,
      image: 0,
      favorites: favorites.length,
    };
    for (const entry of entries) {
      if (entry.kind === "package") tally.package += 1;
      else if (entry.kind === "scene") tally.scene += 1;
      else if (entry.kind === "video") tally.video += 1;
      else if (entry.kind === "image") tally.image += 1;
    }
    return tally;
  }, [entries, favorites.length]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const base: LibraryEntry[] =
      filter === "favorites"
        ? favorites.map((fav) => ({
            path: fav.path,
            name: fav.title,
            kind: fav.kind,
            meta: "",
          }))
        : entries.filter((entry) => filter === "all" || entry.kind === filter);

    const filtered = query
      ? base.filter((entry) => entry.name.toLowerCase().includes(query))
      : base.slice();

    filtered.sort((a, b) => {
      if (sortMode === "folders") {
        const aDir = a.kind === "directory" ? 0 : 1;
        const bDir = b.kind === "directory" ? 0 : 1;
        if (aDir !== bDir) return aDir - bDir;
      } else if (sortMode === "kind") {
        const kindCmp = a.kind.localeCompare(b.kind);
        if (kindCmp !== 0) return kindCmp;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });

    return filtered;
  }, [entries, favorites, filter, search, sortMode]);

  const images = useMemo(() => visible.filter((e) => e.kind === "image"), [visible]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const allImagesPicked = images.length > 0 && images.every((img) => pickedSet.has(img.path));
  const breadcrumbs = useMemo(() => buildBreadcrumbs(folder), [folder]);
  const filterOptions = useMemo(
    () =>
      FILTER_ORDER.map((tab) => ({
        value: tab.value,
        label: t(language, tab.labelKey),
        count: counts[tab.value],
      })),
    [counts, language],
  );

  async function selectEntry(entry: LibraryEntry) {
    if (entry.kind === "directory") {
      setFilter("all");
      await openFolder(entry.path);
      return;
    }
    try {
      const details = await inspectPackage(entry.path);
      onInspect(details);
    } catch (err) {
      setError(errorText(err));
    }
  }

  function togglePicked(entry: LibraryEntry, shiftKey: boolean) {
    if (entry.kind !== "image") return;
    if (shiftKey && lastPickedPath) {
      const start = images.findIndex((i) => i.path === lastPickedPath);
      const end = images.findIndex((i) => i.path === entry.path);
      if (start !== -1 && end !== -1) {
        const [lo, hi] = start < end ? [start, end] : [end, start];
        const range = images.slice(lo, hi + 1).map((i) => i.path);
        setPicked((prev) => Array.from(new Set([...prev, ...range])));
        setLastPickedPath(entry.path);
        return;
      }
    }
    setPicked((prev) =>
      prev.includes(entry.path)
        ? prev.filter((p) => p !== entry.path)
        : [...prev, entry.path],
    );
    setLastPickedPath(entry.path);
  }

  // TanStack Virtual: only visible cards mount. Grid uses row virtualization
  // keyed by column count from the container width; list virtualizes rows.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollNode, setScrollNode] = useState<HTMLDivElement | null>(null);
  const attachScroll = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollNode(node);
  }, []);
  const [grid, setGrid] = useState({ cols: 3, rowHeight: 180 });
  useEffect(() => {
    const el = scrollNode;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      // Same column count as CSS `repeat(auto-fill, minmax(236px, 1fr))`
      // with a 16px gap, so virtual rows match the rendered grid.
      const cols = Math.max(1, Math.floor((w + GRID_GAP) / (GRID_MIN_CARD + GRID_GAP)));
      const colWidth = Math.max(1, (w - GRID_GAP * (cols - 1)) / cols);
      const frameHeight = Math.round((colWidth * 10) / 16);
      const rowHeight = frameHeight + GRID_GAP;
      setGrid((prev) =>
        prev.cols === cols && prev.rowHeight === rowHeight ? prev : { cols, rowHeight },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollNode]);
  const gridRows = useMemo(
    () => Math.ceil(visible.length / Math.max(1, grid.cols)),
    [visible.length, grid.cols],
  );
  const gridVirtualizer = useVirtualizer({
    count: gridRows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => grid.rowHeight,
    overscan: 2,
  });
  const listVirtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LIST_ROW_HEIGHT,
    overscan: 8,
  });
  useEffect(() => {
    gridVirtualizer.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid.cols, grid.rowHeight]);
  useEffect(() => {
    listVirtualizer.scrollToIndex(0);
    gridVirtualizer.scrollToIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.length, viewMode, folder]);

  function handleStartSlideshow() {
    const chosen = visible.filter((e) => e.kind === "image" && pickedSet.has(e.path));
    if (chosen.length === 0) return;
    const raw = Number(slideInterval);
    const val = Number.isFinite(raw) && raw > 0 ? raw : 1;
    const seconds = slideUnit === "minutes" ? Math.round(val * 60) : Math.round(val);
    onStartSlideshow(chosen, Math.max(5, seconds));
    setSlideshowMode(false);
    setPicked([]);
  }

  function renderGridCard(entry: LibraryEntry) {
    const thumb = thumbs[entry.path];
    const isSelected = entry.path === selectedPath;
    const isActive = activePathSet.has(entry.path);
    const isFav = favoriteSet.has(entry.path);
    const isPicked = pickedSet.has(entry.path);
    const playable = isPlayableKind(entry.kind);
    const title = wallpaperDisplayTitle(entry.name);

    if (entry.kind === "directory") {
      const count = folderItemCount(entry.meta);
      const caption =
        count !== null
          ? `${t(language, "lib.folderKind")} · ${t(language, "lib.folderMeta", { count })}`
          : t(language, "lib.folderKind");
      return (
        <button
          key={entry.path}
          type="button"
          onClick={() => void selectEntry(entry)}
          title={title}
          className="group/folder relative flex aspect-[16/10] w-full min-w-0 flex-col justify-between overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-2 p-4 text-left transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-surface-3"
        >
          <span className="flex size-11 items-center justify-center rounded-[var(--radius-md)] bg-surface-3 text-muted-foreground transition-colors duration-[var(--dur-fast)] group-hover/folder:text-foreground">
            <IconFolder size={28} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold leading-[1.3] text-foreground">
              {title}
            </span>
            <span className="mt-0.5 block truncate text-[11.5px] leading-[1.3] text-muted-foreground">
              {caption}
            </span>
          </span>
        </button>
      );
    }

    const meta = cardMeta(entry, language);
    const mono = isMonoMeta(entry);
    const ring = isActive
      ? "ring-2 ring-primary"
      : isSelected
        ? "ring-2 ring-ring"
        : slideshowMode && isPicked
          ? "ring-2 ring-primary/70"
          : "";
    return (
      <div key={entry.path} className="group relative min-w-0">
        <button
          type="button"
          onClick={(event) => {
            if (slideshowMode && entry.kind === "image") {
              togglePicked(entry, event.shiftKey);
              return;
            }
            void selectEntry(entry);
          }}
          onDoubleClick={() => {
            if (!slideshowMode && playable) onApplyEntry(entry);
          }}
          className={`relative block aspect-[16/10] w-full overflow-hidden rounded-[var(--radius-lg)] bg-surface-2 text-left ${ring}`}
        >
          {thumb ? (
            <img
              src={thumb}
              alt={entry.name}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-[var(--dur-slow)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
            />
          ) : entry.kind === "video" ? (
            <VideoThumb path={entry.path} name={entry.name} language={language} />
          ) : (
            <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
              <IconKind kind={entry.kind} size={26} />
              <span className="text-xs font-medium">{kindLabel(entry.kind, language)}</span>
            </span>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent"
          />
          {isActive ? (
            <span
              className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-[1.4] text-white"
              title={t(language, "lib.active")}
            >
              <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
              {t(language, "lib.playing")}
            </span>
          ) : null}
          {slideshowMode && entry.kind === "image" ? (
            <span
              className={`absolute top-2 right-2 flex size-6 items-center justify-center rounded-[var(--radius-sm)] border ${
                isPicked
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-white/60 bg-black/50 text-white"
              }`}
            >
              {isPicked ? <IconCheck size={14} /> : null}
            </span>
          ) : null}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex min-w-0 flex-col gap-0.5 p-3">
            <span
              className="truncate text-[14.5px] font-semibold leading-[1.3] text-white"
              title={title}
            >
              {title}
            </span>
            <span
              className={`truncate text-[11.5px] leading-[1.3] text-white/75 ${
                mono ? "font-mono" : ""
              }`}
              title={meta}
            >
              {meta}
            </span>
          </span>
        </button>
        {playable && !slideshowMode ? (
          <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-0.5 rounded-full bg-black/65 p-0.5 opacity-0 transition-opacity duration-[var(--dur-fast)] ease-[var(--ease-out)] group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
            <button
              type="button"
              aria-label={t(language, "lib.apply", { name: entry.name })}
              title={t(language, "lib.applyNow")}
              disabled={applyPending}
              onClick={() => onApplyEntry(entry)}
              className="inline-flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-[var(--dur-fast)] hover:bg-primary-hover disabled:opacity-45"
            >
              <IconPlay size={13} />
            </button>
            {onAddToPlaylist ? (
              <button
                type="button"
                aria-label={t(language, "insp.addToPlaylist")}
                title={t(language, "insp.addToPlaylist")}
                onClick={() => onAddToPlaylist(entry)}
                className="inline-flex size-8 items-center justify-center rounded-full text-white transition-colors duration-[var(--dur-fast)] hover:bg-white/15"
              >
                <IconPlus size={14} />
              </button>
            ) : null}
            <button
              type="button"
              aria-label={
                isFav
                  ? t(language, "lib.unfavorite", { name: entry.name })
                  : t(language, "lib.favorite", { name: entry.name })
              }
              title={
                isFav
                  ? t(language, "lib.unfavorite", { name: entry.name })
                  : t(language, "lib.favorite", { name: entry.name })
              }
              aria-pressed={isFav}
              onClick={() => onToggleFavorite(entry)}
              className={`inline-flex size-8 items-center justify-center rounded-full transition-colors duration-[var(--dur-fast)] hover:bg-white/15 ${
                isFav ? "text-warning" : "text-white"
              }`}
            >
              <IconStar size={14} filled={isFav} />
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  function renderListRow(entry: LibraryEntry) {
    const thumb = thumbs[entry.path];
    const isSelected = entry.path === selectedPath;
    const isActive = activePathSet.has(entry.path);
    const isFav = favoriteSet.has(entry.path);
    const isPicked = pickedSet.has(entry.path);
    const playable = isPlayableKind(entry.kind);
    const title = wallpaperDisplayTitle(entry.name);
    const meta = entry.kind === "directory" ? "" : cardMeta(entry, language);
    const mono = isMonoMeta(entry);
    return (
      <div
        key={entry.path}
        className={`flex h-14 items-center gap-3 border-b border-border px-3 transition-colors duration-[var(--dur-fast)] sm:px-4 ${
          isSelected
            ? "bg-primary-tint/50"
            : isActive
              ? "bg-surface-2"
              : "hover:bg-surface-2/60"
        }`}
      >
        <button
          type="button"
          onClick={(event) => {
            if (slideshowMode && entry.kind === "image") {
              togglePicked(entry, event.shiftKey);
              return;
            }
            void selectEntry(entry);
          }}
          onDoubleClick={() => {
            if (!slideshowMode && playable) onApplyEntry(entry);
          }}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="relative flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-surface-2 text-muted-foreground">
            {thumb ? (
              <img
                src={thumb}
                alt={entry.name}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <IconKind kind={entry.kind} size={18} />
            )}
            {isActive ? (
              <span
                aria-hidden="true"
                className="absolute right-1 bottom-1 size-1.5 rounded-full bg-success ring-2 ring-black/30"
              />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="truncate text-sm font-medium leading-[1.4] text-foreground"
                title={title}
              >
                {title}
              </span>
              {isActive ? (
                <Badge tone="success" dot className="shrink-0">
                  {t(language, "lib.active")}
                </Badge>
              ) : null}
              {slideshowMode && entry.kind === "image" && isPicked ? (
                <Badge tone="accent" className="shrink-0">
                  {t(language, "lib.selected")}
                </Badge>
              ) : null}
            </span>
            <span className="mt-0.5 flex min-w-0 items-center gap-2">
              <Badge tone="neutral" className="shrink-0">
                {kindLabel(entry.kind, language)}
              </Badge>
              {meta ? (
                <span
                  className={`truncate text-[11.5px] leading-[1.3] text-muted-foreground ${
                    mono ? "font-mono" : ""
                  }`}
                  title={meta}
                >
                  {meta}
                </span>
              ) : null}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          {playable ? (
            <>
              <RowAction
                label={t(language, "lib.apply", { name: entry.name })}
                title={t(language, "lib.applyNow")}
                primary
                disabled={applyPending}
                onClick={() => onApplyEntry(entry)}
              >
                <IconPlay size={13} />
              </RowAction>
              {onAddToPlaylist ? (
                <RowAction
                  label={t(language, "insp.addToPlaylist")}
                  onClick={() => onAddToPlaylist(entry)}
                >
                  <IconPlus size={14} />
                </RowAction>
              ) : null}
              <RowAction
                label={
                  isFav
                    ? t(language, "lib.unfavorite", { name: entry.name })
                    : t(language, "lib.favorite", { name: entry.name })
                }
                active={isFav}
                pressed={isFav}
                onClick={() => onToggleFavorite(entry)}
              >
                <IconStar size={14} filled={isFav} />
              </RowAction>
            </>
          ) : (
            <Button variant="ghost" size="md" onClick={() => void selectEntry(entry)}>
              {t(language, "lib.open")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      {showWorkshop ? (
        <WorkshopView
          language={language}
          onClose={() => setShowWorkshop(false)}
          onInstalled={(path) => {
            setShowWorkshop(false);
            const dir = parentDir(path);
            if (dir) void openFolder(dir, false);
          }}
          onUninstalled={() => {
            void openFolder(folder, false);
          }}
        />
      ) : null}

      {/* Toolbar: path row + search, filters, sort and view switch */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setEditingPath(false);
            setFilter("all");
            void openFolder(pathInput.trim());
          }}
          className="flex min-w-[240px] flex-1 flex-wrap items-center gap-2"
        >
          <Button
            variant="secondary"
            size="md"
            disabled={loading}
            onClick={() => void browseFolder()}
            title={t(language, "lib.browseTitle")}
          >
            <IconFolder size={15} />
            <span>{t(language, "lib.browse")}</span>
          </Button>
          <IconButton
            label={t(language, "lib.parentLabel")}
            variant="ghost"
            size="sm"
            disabled={!parentFolder || loading}
            onClick={() => {
              if (!parentFolder) return;
              setFilter("all");
              void openFolder(parentFolder);
            }}
          >
            <IconFolderUp size={16} />
          </IconButton>
          <Button
            variant="ghost"
            size="md"
            disabled={loading}
            onClick={() => void openDefaultFolder()}
            title={t(language, "lib.defaultTitle")}
          >
            {t(language, "lib.default")}
          </Button>
          <Button
            variant="ghost"
            size="md"
            onClick={() => setShowWorkshop(true)}
            title={t(language, "workshop.subtitle")}
          >
            {t(language, "workshop.button")}
          </Button>

          {editingPath || breadcrumbs.length === 0 ? (
            <div className="flex min-w-[200px] flex-1 flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1">
                <input
                  aria-label={t(language, "lib.pathLabel")}
                  value={pathInput}
                  onChange={(event) => setPathInput(event.currentTarget.value)}
                  placeholder={t(language, "lib.pathPlaceholder")}
                  spellCheck={false}
                  className="h-8 w-full rounded-[var(--radius-md)] border border-border bg-input px-3 font-mono text-xs text-foreground placeholder:text-faint-foreground"
                />
              </div>
              <Button type="submit" variant="secondary" size="md" disabled={loading}>
                {t(language, "lib.open")}
              </Button>
              {breadcrumbs.length > 0 ? (
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => {
                    setPathInput(folder);
                    setEditingPath(false);
                  }}
                >
                  {t(language, "lib.cancel")}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="flex min-h-[34px] min-w-[200px] flex-1 items-center gap-2 overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-2 px-2.5">
              <nav
                aria-label={t(language, "lib.breadcrumbs")}
                className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
              >
                {breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <span
                      key={crumb.path}
                      className="inline-flex min-w-0 shrink items-center gap-0.5"
                    >
                      {index > 0 ? (
                        <IconChevronRight size={12} className="shrink-0 text-faint-foreground" />
                      ) : null}
                      <button
                        type="button"
                        disabled={loading || isLast}
                        onClick={() => {
                          setFilter("all");
                          void openFolder(crumb.path);
                        }}
                        title={crumb.path}
                        className={`inline-flex min-h-8 max-w-[160px] items-center rounded-[var(--radius-xs)] px-1.5 py-1 font-mono text-[13px] leading-[1.3] transition-colors duration-[var(--dur-fast)] ${
                          isLast
                            ? "font-medium text-foreground"
                            : "text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                        }`}
                      >
                        <span className="truncate">{crumb.label}</span>
                      </button>
                    </span>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={() => {
                  setPathInput(folder);
                  setEditingPath(true);
                }}
                className="inline-flex min-h-8 shrink-0 items-center rounded-[var(--radius-xs)] px-2 py-1 text-xs font-medium text-primary-ink transition-colors duration-[var(--dur-fast)] hover:bg-primary-tint"
              >
                {t(language, "lib.edit")}
              </button>
            </div>
          )}

          <IconButton
            label={t(language, "lib.reload")}
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={() => void openFolder(folder)}
          >
            <IconRefresh size={15} className={loading ? "animate-spin" : ""} />
          </IconButton>
        </form>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:w-[280px]">
            <IconSearch
              size={15}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              ref={searchInputRef}
              type="search"
              aria-label={t(language, "lib.filterLabel")}
              placeholder={t(language, "lib.searchHint")}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              className="h-8 w-full rounded-[var(--radius-md)] border border-border bg-input pr-10 pl-8 text-[13px] text-foreground placeholder:text-faint-foreground [&::-webkit-search-cancel-button]:appearance-none"
            />
            {search ? (
              <button
                type="button"
                aria-label={t(language, "lib.clearSearch")}
                title={t(language, "lib.clearSearch")}
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-0 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground transition-colors duration-[var(--dur-fast)] hover:text-foreground"
              >
                <IconClose size={14} />
              </button>
            ) : (
              <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">
                <Kbd>/</Kbd>
              </span>
            )}
          </div>

          <div className="min-w-0 max-w-full">
            <SegmentedControl
              ariaLabel={t(language, "lib.filterByType")}
              value={filter}
              onChange={(next) => setFilter(next)}
              options={filterOptions}
              size="md"
            />
          </div>

          <label className="relative inline-flex min-w-0 items-center">
            <span className="sr-only">{t(language, "lib.sortLabel")}</span>
            <select
              aria-label={t(language, "lib.sortAria")}
              value={sortMode}
              onChange={(event) => setSortMode(event.currentTarget.value as SortMode)}
              className="h-8 max-w-full appearance-none rounded-[var(--radius-md)] border border-border bg-input pr-7 pl-2.5 text-xs text-foreground"
            >
              <option value="folders">{t(language, "lib.sortFolders")}</option>
              <option value="name">{t(language, "lib.sortName")}</option>
              <option value="kind">{t(language, "lib.sortKind")}</option>
            </select>
            <IconChevronDown
              size={14}
              className="pointer-events-none absolute right-2 text-muted-foreground"
            />
          </label>

          {images.length > 0 ? (
            <Button
              variant={slideshowMode ? "secondary" : "outline"}
              size="md"
              onClick={() => {
                setSlideshowMode((prev) => !prev);
                setPicked([]);
              }}
            >
              <IconSlideshow size={15} />
              <span>
                {slideshowMode ? t(language, "lib.exitSlideshow") : t(language, "lib.slideshow")}
              </span>
            </Button>
          ) : null}

          <div
            role="group"
            aria-label={t(language, "lib.layout")}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-[var(--radius-md)] border border-border bg-surface-1 p-0.5"
          >
            <IconButton
              label={t(language, "lib.grid")}
              variant={viewMode === "grid" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={viewMode === "grid"}
              onClick={() => onChangeViewMode("grid")}
            >
              <IconLibrary size={15} />
            </IconButton>
            <IconButton
              label={t(language, "lib.list")}
              variant={viewMode === "list" ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={viewMode === "list"}
              onClick={() => onChangeViewMode("list")}
            >
              <IconList size={15} />
            </IconButton>
          </div>
        </div>
      </div>

      {/* Multi-select Image Slideshow bar */}
      {slideshowMode ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-primary/25 bg-primary-tint px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {t(language, "lib.slideTitle")}
            </p>
            <p className="text-xs text-muted-foreground">{t(language, "lib.slideHint")}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="md"
              onClick={() => {
                setPicked(allImagesPicked ? [] : images.map((i) => i.path));
                setLastPickedPath(null);
              }}
            >
              {allImagesPicked
                ? t(language, "lib.deselectAll")
                : t(language, "lib.selectAll", { count: images.length })}
            </Button>
            <div className="flex items-center gap-1">
              <input
                aria-label={t(language, "lib.slideValue")}
                inputMode="numeric"
                value={slideInterval}
                onChange={(event) => setSlideInterval(event.currentTarget.value)}
                className="h-8 w-16 rounded-[var(--radius-md)] border border-border bg-input px-2 text-center text-xs tabular-nums text-foreground"
              />
              <select
                aria-label={t(language, "lib.slideUnit")}
                value={slideUnit}
                onChange={(event) =>
                  setSlideUnit(event.currentTarget.value === "seconds" ? "seconds" : "minutes")
                }
                className="h-8 rounded-[var(--radius-md)] border border-border bg-input px-2 text-xs text-foreground"
              >
                <option value="seconds">{t(language, "lib.sec")}</option>
                <option value="minutes">{t(language, "lib.min")}</option>
              </select>
            </div>
            <Button
              variant="primary"
              size="md"
              disabled={picked.length === 0 || applyPending}
              onClick={handleStartSlideshow}
            >
              <IconPlay size={13} />
              <span>
                {picked.length === 0
                  ? t(language, "lib.selectImages")
                  : t(language, "lib.rotateImages", { count: picked.length })}
              </span>
            </Button>
          </div>
        </div>
      ) : null}

      {error && filter !== "favorites" ? (
        <ErrorBanner
          title={t(language, "lib.couldNotOpen")}
          message={error}
          action={
            <Button size="md" variant="secondary" onClick={() => void openFolder(folder)}>
              {t(language, "lib.retry")}
            </Button>
          }
        />
      ) : null}

      {/* Main Content Region */}
      {truncated && !loading && filter !== "favorites" ? (
        <p className="flex items-start gap-2 rounded-[var(--radius-md)] border border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
          <IconAlert size={14} className="mt-0.5 shrink-0" />
          <span>{t(language, "lib.truncated", { count: entries.length })}</span>
        </p>
      ) : null}
      {loading && filter !== "favorites" ? (
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(236px, 1fr))" }}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[16/10] animate-pulse rounded-[var(--radius-lg)] bg-surface-2"
            />
          ))}
        </div>
      ) : error && entries.length === 0 && filter !== "favorites" ? null : visible.length === 0 ? (
        <EmptyState
          icon={filter === "favorites" ? <IconStar size={20} /> : <IconFolder size={20} />}
          title={
            filter === "favorites"
              ? t(language, "lib.noFavorites")
              : entries.length === 0
                ? t(language, "lib.folderEmpty")
                : t(language, "lib.noMatch")
          }
          description={
            filter === "favorites"
              ? t(language, "lib.noFavoritesHint")
              : entries.length === 0
                ? t(language, "lib.folderEmptyHint")
                : t(language, "lib.noMatchHint")
          }
          action={
            filter === "favorites" || entries.length > 0 ? (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                {t(language, "lib.showAll")}
              </Button>
            ) : (
              <Button variant="secondary" size="md" onClick={() => void openDefaultFolder()}>
                {t(language, "lib.openDefault")}
              </Button>
            )
          }
        />
      ) : viewMode === "grid" ? (
        <div
          ref={attachScroll}
          className="scroll-stable max-h-[calc(100vh-340px)] min-h-[280px] overflow-y-auto pr-1"
        >
          <div
            className="relative w-full"
            style={{ height: `${gridVirtualizer.getTotalSize()}px` }}
          >
            {gridVirtualizer.getVirtualItems().map((vRow) => {
              const rowIndex = vRow.index;
              const rowEntries = visible.slice(
                rowIndex * grid.cols,
                rowIndex * grid.cols + grid.cols,
              );
              return (
                <div
                  key={vRow.key}
                  className="grid items-start gap-4"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    gridTemplateColumns: `repeat(${Math.max(1, grid.cols)}, minmax(0, 1fr))`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                >
                  {rowEntries.map((entry) => renderGridCard(entry))}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface-1">
          <div
            ref={attachScroll}
            className="scroll-stable relative max-h-[calc(100vh-340px)] min-h-[280px] overflow-y-auto"
          >
            <div
              className="relative w-full"
              style={{ height: `${listVirtualizer.getTotalSize()}px` }}
            >
              {listVirtualizer.getVirtualItems().map((vRow) => {
                const entry = visible[vRow.index];
                if (!entry) return null;
                return (
                  <div
                    key={vRow.key}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                  >
                    {renderListRow(entry)}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
