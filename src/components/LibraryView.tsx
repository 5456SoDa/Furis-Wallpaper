import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { LayoutGrid, List, Play, Plus, Star } from "lucide-react";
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
import { t, type Language } from "../i18n";
import type { Inspection, LibraryEntry, WallpaperStatus } from "../types";
import { isPlayableKind, kindLabel, wallpaperDisplayTitle } from "../types";
import {
  IconCheck,
  IconChevronRight,
  IconClose,
  IconFolder,
  IconFolderUp,
  IconKind,
  IconPlay,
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
  SegmentedControl,
} from "./ui/Primitives";
import { WorkshopView } from "./WorkshopView";
import { WORKSHOP_ENABLED, parentDir } from "../workshop";

interface LibraryViewProps {
  language: Language;
  selectedPath: string | null;
  initialPath: string;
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

const FILTER_ORDER: { value: KindFilter; labelKey: string }[] = [
  { value: "all", labelKey: "lib.filterAll" },
  { value: "package", labelKey: "lib.filterPackages" },
  { value: "scene", labelKey: "lib.filterScenes" },
  { value: "video", labelKey: "lib.filterVideos" },
  { value: "image", labelKey: "lib.filterImages" },
  { value: "favorites", labelKey: "lib.filterFavorites" },
];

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
        <IconKind kind="video" size={24} />
        <span className="text-xs font-medium">{t(language, "lib.video")}</span>
      </div>
    );
  }

  return (
    <>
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
        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
      />
      {/* A dark chip keeps the label readable on any frame, bright or dark. */}
      <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-[4px] bg-black/55 px-1.5 py-0.5 text-xs font-medium text-white">
        <IconPlay size={10} />
        {t(language, "lib.video")}
      </span>
    </>
  );
}

export function LibraryView({
  language,
  selectedPath,
  initialPath,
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

  const openFolder = useCallback(
    async (targetPath: string, remember = true) => {
      setLoading(true);
      setError(null);
      setPicked([]);
      setLastPickedPath(null);
      try {
        const resolvedPath = targetPath.trim() || (await defaultLibraryPath());
        const listing = await listLibrary(resolvedPath);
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
        setError(errorText(err));
      } finally {
        setLoading(false);
      }
    },
    [hydrateThumbs, onFolderChange],
  );

  useEffect(() => {
    if (startedRef.current) return;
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
  }, [initialPath, openFolder]);

  useEffect(() => {
    if (!refreshKey) return;
    void openFolder(folder, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function browseFolder() {
    try {
      const picked = await openFolderDialog({
        directory: true,
        multiple: false,
        title: t(language, "lib.chooseFolder"),
        defaultPath: folder || undefined,
      });
      if (typeof picked !== "string" || !picked) return;
      setFilter("all");
      setEditingPath(false);
      await openFolder(picked);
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
  const [gridCols, setGridCols] = useState(3);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      // Card minimum 220px + 14px gap: 3 cols need 688px, 2 cols need 454px.
      // (Tailwind sm:/lg: breakpoints use viewport width and cut cards at
      // the right edge once the sidebar narrows the content column.)
      setGridCols(w >= 700 ? 3 : w >= 470 ? 2 : 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const gridRows = useMemo(
    () => Math.ceil(visible.length / Math.max(1, gridCols)),
    [visible.length, gridCols],
  );
  const gridVirtualizer = useVirtualizer({
    count: gridRows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 232,
    overscan: 2,
  });
  const listVirtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    overscan: 8,
  });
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

  return (
    <div className="space-y-4">
      {showWorkshop ? (
        <WorkshopView
          language={language}
          onClose={() => setShowWorkshop(false)}
          onInstalled={(path) => {
            setShowWorkshop(false);
            const dir = parentDir(path);
            if (dir) void openFolder(dir, false);
          }}
        />
      ) : null}
      {/* Glass Folder Address & Breadcrumbs Bar */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setEditingPath(false);
          setFilter("all");
          void openFolder(pathInput.trim());
        }}
        className="glass-panel flex flex-wrap items-center gap-2 rounded-[8px] p-2.5"
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => void browseFolder()}
          title={t(language, "lib.browseTitle")}
        >
          <IconFolder size={15} />
          <span>{t(language, "lib.browse")}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!parentFolder || loading}
          onClick={() => {
            if (!parentFolder) return;
            setFilter("all");
            void openFolder(parentFolder);
          }}
          title={t(language, "lib.parentTitle")}
          aria-label={t(language, "lib.parentLabel")}
        >
          <IconFolderUp size={15} />
          <span className="hidden sm:inline">{t(language, "lib.up")}</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={async () => {
            try {
              setFilter("all");
              const def = await defaultLibraryPath();
              await openFolder(def);
            } catch (err) {
              setError(errorText(err));
            }
          }}
          title={t(language, "lib.defaultTitle")}
        >
          {t(language, "lib.default")}
        </Button>
        {WORKSHOP_ENABLED ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowWorkshop(true)}
            title={t(language, "workshop.subtitle")}
          >
            {t(language, "workshop.button")}
          </Button>
        ) : null}

        <div className="relative min-w-[180px] flex-1 sm:max-w-72">
          <IconSearch
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchInputRef}
            type="search"
            aria-label={t(language, "lib.filterLabel")}
            placeholder={t(language, "lib.filterPlaceholder")}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            className="h-8 w-full rounded-[var(--radius-md)] border border-border bg-input pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground"
          />
          {search ? (
            <button
              type="button"
              aria-label={t(language, "lib.clearSearch")}
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <IconClose size={12} />
            </button>
          ) : null}
        </div>

        {editingPath || breadcrumbs.length === 0 ? (
          <>
            <div className="relative min-w-[200px] flex-1">
              <input
                aria-label={t(language, "lib.pathLabel")}
                value={pathInput}
                onChange={(event) => setPathInput(event.currentTarget.value)}
                placeholder={t(language, "lib.pathPlaceholder")}
                spellCheck={false}
                className="h-8 w-full rounded-[var(--radius-sm)] border border-border bg-input px-3 font-mono text-xs text-foreground"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" disabled={loading}>
              {t(language, "lib.open")}
            </Button>
            {breadcrumbs.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPathInput(folder);
                  setEditingPath(false);
                }}
              >
                {t(language, "lib.cancel")}
              </Button>
            ) : null}
          </>
        ) : (
          <div className="flex min-w-[200px] flex-1 items-center justify-between gap-2 overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface-2/50 px-2.5 py-1">
            <nav aria-label={t(language, "lib.breadcrumbs")} className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <span key={crumb.path} className="inline-flex shrink-0 items-center gap-1">
                    {index > 0 ? (
                      <IconChevronRight size={12} className="text-muted-foreground" />
                    ) : null}
                    <button
                      type="button"
                      disabled={loading || isLast}
                      onClick={() => {
                        setFilter("all");
                        void openFolder(crumb.path);
                      }}
                      className={`rounded px-1.5 py-0.5 font-mono text-xs transition-colors ${
                        isLast
                          ? "font-medium text-foreground"
                          : "text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                      }`}
                    >
                      {crumb.label}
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
              className="shrink-0 rounded px-2 py-0.5 text-xs font-medium text-primary-ink hover:bg-primary-tint"
            >
              {t(language, "lib.edit")}
            </button>
          </div>
        )}

        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          aria-label={t(language, "lib.reload")}
          title={t(language, "lib.reloadTitle")}
          onClick={() => void openFolder(folder)}
        >
          <IconRefresh size={14} className={loading ? "animate-spin" : ""} />
        </Button>
      </form>

      {/* Search, Filter & Sort Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t(language, "lib.filterByType")} className="flex flex-wrap gap-1">
            {FILTER_ORDER.filter((tab) => tab.value === "all" || tab.value === "favorites" || counts[tab.value as KindFilter] > 0).map((tab) => {
              const active = filter === tab.value;
              const count = counts[tab.value];
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab.value)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-primary-tint text-primary-ink"
                      : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  }`}
                >
                  <span>{t(language, tab.labelKey as import("../i18n").TranslationKey)}</span>
                  <span className="tabular-nums text-xs opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="sr-only">{t(language, "lib.sortLabel")}</span>
            <select
              aria-label={t(language, "lib.sortAria")}
              value={sortMode}
              onChange={(event) => setSortMode(event.currentTarget.value as SortMode)}
              className="h-8 rounded-[var(--radius-sm)] border border-border bg-input px-2 text-xs text-foreground"
            >
              <option value="folders">{t(language, "lib.sortFolders")}</option>
              <option value="name">{t(language, "lib.sortName")}</option>
              <option value="kind">{t(language, "lib.sortKind")}</option>
            </select>
          </label>

          {images.length > 0 ? (
            <Button
              variant={slideshowMode ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setSlideshowMode((prev) => !prev);
                setPicked([]);
              }}
            >
              <IconSlideshow size={14} />
              <span>{slideshowMode ? t(language, "lib.exitSlideshow") : t(language, "lib.slideshow")}</span>
            </Button>
          ) : null}

          <SegmentedControl
            ariaLabel={t(language, "lib.layout")}
            value={viewMode}
            onChange={onChangeViewMode}
            options={[
              { value: "grid", label: t(language, "lib.grid"), icon: <LayoutGrid size={13} strokeWidth={1.5} /> },
              { value: "list", label: t(language, "lib.list"), icon: <List size={13} strokeWidth={1.5} /> },
            ]}
          />
        </div>
      </div>

      {/* Multi-select Image Slideshow bar */}
      {slideshowMode ? (
        <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-primary-tint px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-foreground">
              {t(language, "lib.slideTitle")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t(language, "lib.slideHint")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPicked(allImagesPicked ? [] : images.map((i) => i.path));
                setLastPickedPath(null);
              }}
            >
              {allImagesPicked ? t(language, "lib.deselectAll") : t(language, "lib.selectAll", { count: images.length })}
            </Button>
            <div className="flex items-center gap-1">
              <input
                aria-label={t(language, "lib.slideValue")}
                inputMode="numeric"
                value={slideInterval}
                onChange={(event) => setSlideInterval(event.currentTarget.value)}
                className="h-8 w-16 rounded-[var(--radius-sm)] border border-border bg-input px-2 text-center tabular-nums text-xs text-foreground"
              />
              <select
                aria-label={t(language, "lib.slideUnit")}
                value={slideUnit}
                onChange={(event) =>
                  setSlideUnit(event.currentTarget.value === "seconds" ? "seconds" : "minutes")
                }
                className="h-8 rounded-[var(--radius-sm)] border border-border bg-input px-2 text-xs text-foreground"
              >
                <option value="seconds">{t(language, "lib.sec")}</option>
                <option value="minutes">{t(language, "lib.min")}</option>
              </select>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={picked.length === 0 || applyPending}
              onClick={handleStartSlideshow}
            >
              <IconPlay size={13} />
              <span>
                {picked.length === 0 ? t(language, "lib.selectImages") : t(language, "lib.rotateImages", { count: picked.length })}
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
            <Button size="sm" variant="secondary" onClick={() => void openFolder(folder)}>
              {t(language, "lib.retry")}
            </Button>
          }
        />
      ) : null}

      {/* Main Content Region */}
      {truncated && !loading && filter !== "favorites" ? (
        <p className="rounded-[var(--radius-sm)] border border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
          {t(language, "lib.truncated", { count: entries.length })}
        </p>
      ) : null}
      {loading && filter !== "favorites" ? (
        <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, gridCols)}, minmax(0, 1fr))` }}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-[8px] bg-surface-1"
            >
              <div className="aspect-video animate-pulse bg-surface-2" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-2/3 animate-pulse rounded bg-surface-2" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
              </div>
            </div>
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
                size="sm"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                {t(language, "lib.showAll")}
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "grid" ? (
        <div
          ref={scrollRef}
          className="scroll-stable max-h-[calc(100vh-340px)] min-h-[280px] overflow-y-auto pr-1"
        >
          <div className="relative" style={{ height: `${gridVirtualizer.getTotalSize()}px` }}>
            {gridVirtualizer.getVirtualItems().map((vRow) => {
              const rowIndex = vRow.index;
              const rowEntries = visible.slice(rowIndex * gridCols, rowIndex * gridCols + gridCols);
              return (
                <div
                  key={vRow.key}
                  className="grid gap-3.5"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    gridTemplateColumns: `repeat(${Math.max(1, gridCols)}, minmax(0, 1fr))`,
                    transform: `translateY(${vRow.start}px)`,
                    paddingBottom: 14,
                  }}
                >
                  {rowEntries.map((entry) => {
                    const thumb = thumbs[entry.path];
                    const isSelected = entry.path === selectedPath;
                    const isActive = activePathSet.has(entry.path);
                    const isFav = favoriteSet.has(entry.path);
                    const isPicked = pickedSet.has(entry.path);
                    const playable = isPlayableKind(entry.kind);
                    return (
                      <div
                        key={entry.path}
                        className={`group relative flex flex-col overflow-hidden rounded-[8px] bg-surface-1 ${
                          isSelected ? "ring-2 ring-inset ring-primary" : ""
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
                          className="relative aspect-video w-full overflow-hidden bg-surface-2/80 text-left"
                        >
                          {thumb ? (
                            <img src={thumb} alt={entry.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]" />
                          ) : entry.kind === "video" ? (
                            <VideoThumb path={entry.path} name={entry.name} language={language} />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
                              <IconKind kind={entry.kind} size={24} />
                              <span className="text-xs font-medium">{kindLabel(entry.kind, language)}</span>
                            </div>
                          )}
                          {isActive ? (
                            <span className="absolute top-2 left-2 inline-flex items-center gap-1" title={t(language, "lib.active")}>
                              <span aria-hidden="true" className="size-[6px] rounded-full bg-success ring-2 ring-black/30" />
                              <span className="sr-only">{t(language, "lib.active")}</span>
                            </span>
                          ) : null}
                          {!slideshowMode ? (
                            <span className="pointer-events-none absolute top-2 right-2 rounded-[4px] bg-black/45 px-1.5 py-0.5 text-[11px] font-medium text-white/85">
                              {kindLabel(entry.kind, language)}
                            </span>
                          ) : null}
                          {slideshowMode && entry.kind === "image" ? (
                            <span className={`absolute top-2 right-2 flex size-6 items-center justify-center rounded-[var(--radius-sm)] border ${isPicked ? "border-primary bg-primary text-primary-foreground" : "border-white/50 bg-black/50 text-white"}`}>
                              {isPicked ? <IconCheck size={14} /> : null}
                            </span>
                          ) : null}
                          {/* Bottom scrim so the hover tools stay readable on bright previews. */}
                          {playable && !slideshowMode ? (
                            <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                          ) : null}
                          {/* Hover tools (spek v2.0): star / add-to-playlist / play. No button strip under the card. */}
                          {playable && !slideshowMode ? (
                            <span className="absolute right-2 bottom-2 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                              <span
                                role="button"
                                tabIndex={0}
                                aria-label={isFav ? t(language, "lib.unfavorite", { name: entry.name }) : t(language, "lib.favorite", { name: entry.name })}
                                aria-pressed={isFav}
                                title={t(language, "lib.favorite", { name: entry.name })}
                                onClick={(e) => { e.stopPropagation(); onToggleFavorite(entry); }}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onToggleFavorite(entry); } }}
                                className={`flex size-7 items-center justify-center rounded-[6px] bg-black/60 transition-colors ${isFav ? "text-warning" : "text-white hover:bg-black/80"}`}
                              >
                                <Star size={13} strokeWidth={1.5} fill={isFav ? "currentColor" : "none"} />
                              </span>
                              {onAddToPlaylist ? (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  aria-label={t(language, "insp.addToPlaylist")}
                                  title={t(language, "insp.addToPlaylist")}
                                  onClick={(e) => { e.stopPropagation(); onAddToPlaylist(entry); }}
                                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onAddToPlaylist(entry); } }}
                                  className="flex size-7 items-center justify-center rounded-[6px] bg-black/60 text-white transition-colors hover:bg-black/80"
                                >
                                  <Plus size={13} strokeWidth={1.5} />
                                </span>
                              ) : null}
                              <span
                                role="button"
                                tabIndex={0}
                                aria-label={t(language, "lib.apply", { name: entry.name })}
                                title={t(language, "lib.applyNow")}
                                onClick={(e) => { e.stopPropagation(); if (!applyPending) onApplyEntry(entry); }}
                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (!applyPending) onApplyEntry(entry); } }}
                                className={`flex size-7 items-center justify-center rounded-[6px] bg-black/60 text-white transition-colors hover:bg-primary ${applyPending ? "opacity-45" : ""}`}
                              >
                                <Play size={12} strokeWidth={1.5} />
                              </span>
                            </span>
                          ) : null}
                        </button>
                        <div className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => void selectEntry(entry)}
                            className="block w-full truncate text-left text-sm font-medium text-foreground hover:text-primary-ink"
                            title={entry.path}
                          >
                            {wallpaperDisplayTitle(entry.name)}
                          </button>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {entry.meta || kindLabel(entry.kind, language)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[8px] bg-surface-1">
          <div className="grid grid-cols-[1fr_90px_110px_120px] border-b border-border bg-surface-2/60 px-4 py-2.5 text-xs font-medium text-muted-foreground">
            <span>{t(language, "lib.nameCol")}</span>
            <span>{t(language, "lib.typeCol")}</span>
            <span>{t(language, "lib.statusCol")}</span>
            <span className="text-right">{t(language, "lib.actionsCol")}</span>
          </div>
          <div ref={scrollRef} className="scroll-stable relative max-h-[calc(100vh-340px)] min-h-[280px] overflow-y-auto">
            <div className="relative w-full" style={{ height: `${listVirtualizer.getTotalSize()}px` }}>
              {listVirtualizer.getVirtualItems().map((vRow) => {
                const entry = visible[vRow.index];
                if (!entry) return null;
                const isSelected = entry.path === selectedPath;
                const isActive = activePathSet.has(entry.path);
                const isFav = favoriteSet.has(entry.path);
                const playable = isPlayableKind(entry.kind);
                return (
                  <div
                    key={vRow.key}
                    className={`grid grid-cols-[1fr_90px_110px_120px] items-center border-b border-border px-4 text-sm transition-colors ${isSelected ? "bg-primary-tint/50" : "hover:bg-surface-2/50"}`}
                    style={{ position: "absolute", top: 0, left: 0, width: "100%", height: `${vRow.size}px`, transform: `translateY(${vRow.start}px)` }}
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
                      className="flex min-w-0 items-center gap-2.5 text-left font-medium text-foreground hover:text-primary-ink"
                    >
                      <IconKind kind={entry.kind} size={16} />
                      <span className="truncate">{wallpaperDisplayTitle(entry.name)}</span>
                      {entry.meta ? <span className="hidden shrink-0 text-xs text-muted-foreground lg:inline">{entry.meta}</span> : null}
                    </button>
                    <span className="px-3 text-xs text-muted-foreground">{kindLabel(entry.kind, language)}</span>
                    <span className="px-3">
                      {isActive ? (
                        <Badge tone="success" dot>{t(language, "lib.active")}</Badge>
                      ) : slideshowMode && pickedSet.has(entry.path) ? (
                        <Badge tone="accent">{t(language, "lib.selected")}</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">{playable ? t(language, "lib.ready") : t(language, "lib.folderKind")}</span>
                      )}
                    </span>
                    <span className="px-4 text-right">
                      {playable ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={isFav ? t(language, "lib.unfavorite", { name: entry.name }) : t(language, "lib.favorite", { name: entry.name })}
                            aria-pressed={isFav}
                            onClick={() => onToggleFavorite(entry)}
                            className={`flex size-7 items-center justify-center rounded-[6px] transition-colors ${isFav ? "text-warning" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"}`}
                          >
                            <Star size={13} strokeWidth={1.5} fill={isFav ? "currentColor" : "none"} />
                          </button>
                          <button
                            type="button"
                            aria-label={t(language, "lib.apply", { name: entry.name })}
                            disabled={applyPending}
                            onClick={() => onApplyEntry(entry)}
                            title={t(language, "lib.applyNow")}
                            className="flex size-7 items-center justify-center rounded-[6px] bg-surface-2/80 text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-45"
                          >
                            <Play size={12} strokeWidth={1.5} />
                          </button>
                        </span>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => void selectEntry(entry)}>
                          {t(language, "lib.open")}
                        </Button>
                      )}
                    </span>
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
