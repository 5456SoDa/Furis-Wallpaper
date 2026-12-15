# Furis UI Redesign Spec — "Gallery OS"

**Date:** 2026-12-15
**Status:** Draft for review
**Scope:** Presentation layer only (`src/`). No daemon, IPC, Rust, or storage-schema changes.

---

## 1. Why redesign

The current 0.3.1 UI is a dark "Aurora glass" dashboard. It works, but it has
the shape of a generic admin template rather than a wallpaper studio:

- **The art is not the hero.** Wallpapers sit as small thumbnails in a card
  grid while the chrome (sidebar, top bar, bottom bar, badges, borders)
  takes most of the visual weight.
- **Card monotony.** Every block is the same rounded, bordered, shadowless
  panel. Nothing signals hierarchy; folder cards are large empty grey boxes.
- **Default look.** Inter everywhere, violet gradient accents, near-black
  tinted surfaces, identical radii. It reads like any AI-generated dashboard.
- **Weak type hierarchy.** 11–12 px muted labels carry most of the meaning;
  the largest text on screen is a 16 px page title.
- **Duplicated controls.** Scope ("All displays") appears in the top bar and
  again in the transport bar. The sidebar carries an engine card, glass
  controls and a collapse button at once.
- **Thai typography is an afterthought.** Inter has no Thai glyphs, so Thai
  text falls back to a system font with different metrics and weight.

## 2. Direction — "Gallery OS"

Furis is a studio for living images. The interface behaves like a gallery
wall label: quiet, precise, typographic; the wallpapers, displays and live
playback are the work on the wall.

Three ideas carry the identity:

1. **Media-first stage.** Images and video fill their frames edge to edge.
   Chrome is tonal (surface steps and hairlines), not boxed. Only floating
   layers (dialogs, popovers, drawer, toasts) cast shadows.
2. **The accent is borrowed from the art.** The default accent is a refined
   iris periwinkle. When a wallpaper is playing and "Tint with wallpaper" is
   on, the accent for live indicators and highlights is derived from the
   wallpaper's dominant colour. The app's colour changes with what is on
   the desktop. (The runtime `readableAccent` / `onAccent` logic already
   exists; this spec gives it a new palette and surface targets.)
3. **Editorial typography, bilingual by design.** Anuphan (Thai + Latin,
   loopless, Cadson Demak) is the UI face; Bricolage Grotesque gives page
   titles and the wordmark an editorial voice; JetBrains Mono is reserved
   for technical data only (resolutions, durations, sizes, paths, key caps).
   Thai and English share one scale and one rhythm.

One memorable moment is allowed: the media cards and the transport strip
come alive with the playing wallpaper's colour and motion (equaliser,
countdown). Everything around them stays quiet.

### Anti-goals (explicitly not doing)

- No purple gradient washes, no glow text, no glassmorphism panels inside
  the app window. Window-level Mica/Acrylic stays as an optional finish.
- No emoji icons, no icon font, no new icon library (keep `lucide-react`,
  add custom SVGs only for the brand mark and the five nav glyphs).
- No new state library, router, animation library, or CSS framework.
- No entrance animations on every section. Motion answers an action.

## 3. Typography

### Families (bundled via `@fontsource-variable/*`, no network at runtime)

| Token | Stack | Use |
|---|---|---|
| `--font-display` | `"Bricolage Grotesque Variable", "Anuphan Variable", sans-serif` | Wordmark, page titles, dialog titles, big numbers |
| `--font-sans` | `"Anuphan Variable", "Noto Sans Thai", "Leelawadee UI", system-ui, sans-serif` | All UI text, body, buttons, labels |
| `--font-mono` | `"JetBrains Mono Variable", "Cascadia Mono", ui-monospace, monospace` | Resolution, fps, duration, file size, path, key caps |

`@fontsource-variable/inter` is removed. Fonts are imported once in
`src/main.tsx`; CSP already allows `font-src 'self' data:`.

### Scale (px / line-height / weight / tracking)

| Token | Size | LH | Weight | Tracking | Use |
|---|---|---|---|---|---|
| `--text-display` | `clamp(26px, 2.2vw, 32px)` | 1.12 | 600 | -0.02em | Page title in stage header |
| `--text-title` | 19px | 1.3 | 600 | -0.01em | Dialog titles, inspector title |
| `--text-heading` | 15px | 1.4 | 600 | -0.005em | Section headings |
| `--text-body` | 14px | 1.55 | 400 | 0 | Body, controls |
| `--text-small` | 13px | 1.5 | 400 | 0 | Secondary rows, hints |
| `--text-caption` | 12px | 1.45 | 400 | 0 | Card meta, helper text |
| `--text-label` | 11.5px | 1.3 | 500 | 0.01em | Field labels, nav group labels |

Weights available: 400, 500, 600, 700. Buttons and labels use 500; titles 600.
No all-caps transforms anywhere. No italics for Thai (`:lang(th) em, i { font-style: normal }`).

### Thai rules

- `:lang(th)` sets `--lh-body: 1.7`, title line-height 1.35, `letter-spacing: 0`.
- No uppercase/letter-spacing on Thai strings; tracking tokens apply to
  Latin only (wordmark, display numerals).
- Mono is never used for Thai text.

## 4. Colour

All semantic colours are hex so `src/theme.test.ts` can parse and check
contrast. Alpha values are allowed only for borders and tints.

### Dark — "Darkroom" (default when system is dark)

| Token | Value | Role |
|---|---|---|
| `--background` | `#0B0C10` | App canvas |
| `--surface-1` | `#101218` | Panels, cards |
| `--surface-2` | `#161923` | Raised rows, inputs hover |
| `--surface-3` | `#1E222E` | Active/selected fill, hover |
| `--surface-4` | `#272C3A` | Pressed, tracks |
| `--foreground` | `#F3F1EA` | Primary text (warm paper white) |
| `--muted-foreground` | `#9AA1B2` | Secondary text |
| `--faint-foreground` | `#6C7385` | Disabled, tertiary |
| `--sidebar` | `#0D0F14` | Rail |
| `--card` | `#101218` | Card fill |
| `--popover` | `#161923` | Menus, popovers |
| `--input` | `#0E1015` | Field fill |
| `--primary` | `#8C90FF` | Default accent fill (iris periwinkle) |
| `--primary-hover` | `#A3A6FF` | Hover fill |
| `--primary-foreground` | `#0B0C12` | Text on accent fill |
| `--primary-ink` | `#A5A8FF` | Accent text on dark surfaces |
| `--primary-tint` | `rgb(140 144 255 / 0.16)` | Soft accent fill |
| `--ring` | `#A5A8FF` | Focus ring |
| `--border` | `rgba(255,255,255,0.08)` | Hairline |
| `--border-strong` | `rgba(255,255,255,0.16)` | Emphasised edge |
| `--success` | `#4ADE9C` | Playing, success |
| `--warning` | `#F2B45E` | Warnings |
| `--destructive` | `#FF7070` | Destructive, errors |
| `--scrim` | `rgba(5,6,9,0.72)` | Media scrim, modal backdrop |

### Light — "Paper"

| Token | Value | Role |
|---|---|---|
| `--background` | `#F3F1EB` | Gallery paper canvas |
| `--surface-1` | `#FBFAF7` | Panels, cards |
| `--surface-2` | `#EFEDE6` | Raised rows |
| `--surface-3` | `#E6E3DA` | Active/selected fill |
| `--surface-4` | `#DAD6CB` | Pressed, tracks |
| `--foreground` | `#16181D` | Ink |
| `--muted-foreground` | `#5D6370` | Secondary text |
| `--faint-foreground` | `#8A8E99` | Disabled, tertiary |
| `--sidebar` | `#ECE9E1` | Rail |
| `--card` | `#FBFAF7` | Card fill |
| `--popover` | `#FBFAF7` | Menus |
| `--input` | `#FFFFFF` | Field fill |
| `--primary` | `#5558E0` | Default accent fill |
| `--primary-hover` | `#4447C9` | Hover fill |
| `--primary-foreground` | `#FFFFFF` | Text on accent fill |
| `--primary-ink` | `#4A4DD1` | Accent text on light surfaces |
| `--primary-tint` | `rgb(85 88 224 / 0.12)` | Soft accent fill |
| `--ring` | `#4A4DD1` | Focus ring |
| `--border` | `rgba(22,24,29,0.10)` | Hairline |
| `--border-strong` | `rgba(22,24,29,0.22)` | Emphasised edge |
| `--success` | `#157F4B` | Success |
| `--warning` | `#946200` | Warnings |
| `--destructive` | `#C62828` | Destructive, errors |
| `--scrim` | `rgba(22,24,29,0.45)` | Media scrim, modal backdrop |

### Accent presets (Settings → Appearance)

`ACCENT_PRESETS` in `src/settings.ts` becomes:

| Label | Value |
|---|---|
| Furis | `""` (uses theme default `--primary`) |
| Cobalt | `#2F6BFF` |
| Teal | `#0E9F8E` |
| Moss | `#4D7C0F` |
| Amber | `#C2701A` |
| Rose | `#D6426A` |
| Plum | `#8B5CF6` |
| Slate | `#64748B` |

Runtime accent derivation (App.tsx effect) targets the new surfaces:
`surface = dark ? "#101218" : "#FBFAF7"`. Derived variables stay the same
names (`--primary`, `--primary-hover`, `--primary-tint`, `--primary-ink`,
`--primary-foreground`, `--ring`, `--accent`, `--accent-foreground`).

### Contrast contract (pinned by `src/theme.test.ts`)

For both themes:

- `--foreground` on `--background` and on `--surface-2` ≥ 7:1
- `--muted-foreground` on `--surface-1` ≥ 4.5:1
- `--primary-ink` on `--surface-1` ≥ 4.5:1
- `--primary-foreground` on `--primary` ≥ 4.5:1
- `--destructive` on `--surface-1` ≥ 4.5:1

## 5. Space, radius, elevation, icons, motion

- **Spacing:** 4px base; content padding 24px (32px ≥ 1280px); card gap 16px;
  section gap 28px; panel padding 20px; dense rows 8px vertical.
- **Radii:** `--radius-xs: 4px; --radius-sm: 8px; --radius-md: 12px;
  --radius-lg: 16px; --radius-xl: 22px; --radius-full: 999px`. Media cards
  and panels use `lg`; buttons/inputs use `md`; chips and switches `full`;
  thumbnails inside cards use `sm`.
- **Elevation:** surfaces separate by tonal step + hairline. Shadows only
  for floating layers: `--shadow-pop` (menus/tooltips), `--shadow-overlay`
  (dialogs/drawer), `--shadow-media` (hover lift on media cards, dark only).
- **Icons:** custom SVG set on a 24px grid, 1.75 stroke, round caps/joins,
  sizes 16/18/20. `Icons.tsx` gains `FurisMark` (aperture/iris glyph: three
  offset arcs forming an opening iris around a centre dot, single accent
  gradient) and five nav glyphs: `NavLibrary`, `NavDisplays`, `NavPlaylist`,
  `NavImport`, `NavSettings`. All other icons stay in `Icons.tsx`; lucide is
  used only for window controls and small utility glyphs with the same
  stroke width.
- **Motion:** `--dur-fast: 140ms; --dur-base: 200ms; --dur-slow: 320ms;
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1)`. Hover: media scale 1.03 over
  320ms, scrim fade 140ms, quick actions fade+slide 4px 140ms. Drawer:
  translateX 24px→0 + fade, 320ms ease-out. Dialog: opacity + scale
  0.98→1, 200ms. Toast: slide-up 8px + fade, 200ms. Button press: scale
  0.98. No animation on page change. `prefers-reduced-motion: reduce`
  disables all transforms/animations (existing global rule).

## 6. Shell — "Rail + Stage"

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ▣ Furis                                              ─   ▢   ✕  (40px)  │  title bar (drag)
├───────┬──────────────────────────────────────────────────────────────────┤
│       │  Library                                          [All ▾] [Apply] │  stage header (84px)
│  ◉    │  Browse your folders and apply a wallpaper.                      │
│       ├──────────────────────────────────────────────────────────────────┤
│  ▦    │                                                                  │
│  Library                                                               │
│  ▢    │   scroll area: page content, max-width 1320px, padding 24/32    │
│  Displays                                                              │
│  ≡    │                                                                  │
│  Playlist                                                              │
│  ⇩    │                                                                  │
│  Import                                                                │
│       ├──────────────────────────────────────────────────────────────────┤
│  ⚙    │  ▮▮▮▮  Title · 1920×1080 · All displays        [🔈 ──●] [⏸] [■] │  transport (60px)
│ Settings                                                               │
│ ───── │                                                                  │
│ ● Ready│                                                                 │
└───────┴──────────────────────────────────────────────────────────────────┘
  rail 216px (collapsed 68px)
```

- **TitleBar:** 40px, drag region. Left: `FurisMark` 18px + wordmark
  "Furis" (display font, 600, 13px) + separator + "Live wallpaper"
  (12px muted, hidden < 640px). Right: window buttons 40×32, ghost hover,
  close hover `#D92B2B` with white glyph.
- **Rail (Sidebar):** `--rail-w` 216px, collapsed 68px (persists in
  `settings.sidebarCollapsed`). Top brand block: mark 28px, "Furis"
  (display 17px), "Live wallpaper" caption. Nav list: 5 items with 18px
  custom glyph, label 13.5px 500, count badge (12px mono tabular); active
  item = `surface-3` fill + 3px accent bar at left edge + foreground text;
  hover = `surface-2`. Bottom: engine status row (dot + label 12px,
  opens popover with outputs/telemetry/restart), theme cycle button,
  shortcuts button. No glass popover in the rail; glass/window finish
  moves to Settings → Appearance. On < 900px the rail becomes the
  existing focus-trapped off-canvas drawer.
- **Stage header (TopBar):** page title in display font + one-line hint;
  right: scope selector (segmented control: All displays + up to 3
  monitors, overflow into a select), and on Library the primary
  "Apply" button when a card is inspected. The scope selector appears
  **only here** (remove the duplicate scope chip from the transport bar).
- **Transport (NowPlayingBar):** 60px floating strip pinned to the bottom
  of the stage (`position: sticky` inside stage, margin 16px, radius `lg`,
  surface-2 + hairline, shadow-overlay). Left: 4-bar equaliser while
  playing, title (14px 600, truncated), meta (12px mono muted: target +
  resolution), playlist countdown chip when active. Right: mute toggle +
  volume slider (collapsed to icon on < 1100px), pause/resume, next
  (playlist), clear. When nothing is playing, the strip collapses to a
  40px hint row "Nothing playing. Pick a wallpaper in Library."

## 7. Pages

### 7.1 Library

- **Toolbar row** (inside content, sticky under header): breadcrumb
  path (clickable segments, 13px, mono for the root drive/segment with
  ellipsis), then right-aligned: search field (280px, icon, `/` kbd hint),
  filter segmented control with counts (`All 8`, `Video 3`, `Image 2`,
  `Scene 0`, `Package 0`; overflow scrolls), sort menu, view toggle
  (grid/list icon buttons).
- **Grid:** `repeat(auto-fill, minmax(236px, 1fr))`, gap 16px, virtualised
  as today. Media card: 16:10 frame, `radius-lg`, image `object-cover`,
  scrim gradient bottom (`transparent → rgba(0,0,0,0.78)`), title 14.5px
  600 white at bottom-left, meta 11.5px mono `white/75` under it
  (`1920×1080 · MP4 · 24.3 MB`). Top-right quick actions appear on
  hover/focus-within in a dark translucent pill: Apply (primary), Add to
  playlist, Favorite. Active wallpaper card gets a 2px accent ring and a
  "Playing" chip with a dot (top-left). Folder card: `surface-2` tile with
  a 28px folder glyph, name 14px 600, "Folder · 12 items" caption; no
  giant empty grey box. Scene and package cards show the existing
  generated preview when present, otherwise a kind glyph on `surface-2`.
- **List view:** rows 56px, thumb 64×40 radius-sm, name 14px 500, kind chip,
  meta mono 11.5px muted, trailing actions (Apply, Favorite, More).
- **States:** loading skeleton cards (6, shimmer 1.4s); empty folder:
  `EmptyState` with one sentence + "Open default folder" button; error:
  `ErrorBanner`; truncated listing: quiet notice row (`lib.truncated`).
- **Behaviour unchanged:** double-click applies, single click opens the
  inspector, drag/drop, keyboard shortcuts, favourites filter, slideshow
  builder, workshop entry, `refreshKey`, `onFolderChange`.

### 7.2 Inspector drawer

- Overlay drawer from the right, `--inspector-w: 380px`, full stage height,
  `surface-1`, hairline left edge, `shadow-overlay`, slides in 320ms;
  backdrop `--scrim` click closes. Focus trapped (existing hook).
- Anatomy: header (kind glyph + kind label 12px, close icon button);
  preview (16:10, radius-md, media or preview image); title (19px display);
  meta grid 2 columns (label 11.5px muted / value 12.5px mono): resolution,
  duration, fps, codec, size, path (path spans full width, truncated with
  copy button); playback section (scale segmented Fill/Fit/Stretch/Center,
  volume slider, mute switch, rate slider); actions pinned to bottom:
  primary Apply, secondary Favorite, Add to playlist, Reveal in folder.
- All existing callbacks (`onApply`, `onToggleFavorite`, `onAddToPlaylist`,
  `onUpdateSettings`, `onClose`) keep their signatures.

### 7.3 Displays

- Header meta line: "1 output · AC power · 1920×1080 @ 144 Hz" (mono values).
- **Wall canvas:** monitors drawn proportionally in a bordered `surface-1`
  panel with a faint dot grid; each monitor card shows live thumbnail (or
  wallpaper thumb), connector name, resolution/scale, state chip
  (Playing/Paused/Idle), and inline pause/resume. Clicking a monitor sets
  the scope.
- **Per-display rows** below: name, assigned wallpaper title, state, quick
  actions (Pause, Clear).
- **Meters panel** (right column on ≥ 1200px, stacked below on smaller):
  CPU and RAM sparklines with big mono values, network Rx/Tx, power source,
  engine status with Restart / Stop buttons. No "1 output" KPI card.

### 7.4 Playlist

- Two columns: queue (flex) + rotation column (300px).
- Queue row: drag handle, index (mono 11.5px), thumb 56×36, title 14px 500,
  kind + duration caption, remove icon button. Current item: accent bar
  left + `surface-3` fill + countdown chip (mono). Empty state: invitation
  with two actions (Browse library, Add from favourites).
- Rotation card: enabled switch, interval (segmented 5m / 15m / 30m / 1h +
  custom number input in minutes), shuffle switch, Next now button.
- "Recently applied" compact list (max 8) with "+" add button.

### 7.5 Import

- Two columns: form card (flex) + "What works" panel (320px).
- Form: heading "Paste a direct link", URL input with link glyph, primary
  "Download" button, inline progress (downloading state with byte count if
  available), success state card (kind chip, filename, size, "Open folder",
  "Apply now"), error inline under the field.
- "What works" panel: rows with check/cross glyphs: direct image/video
  links (mp4, webm, mov, mkv, png, jpg, gif, bmp), HTTPS only, up to
  512 MB, private/local hosts blocked, files land in `Pictures/Furis/Imports`.

### 7.6 Settings

- Two columns: sticky section index (200px, text links with active marker)
  + content column (max 720px). Sections separated by hairlines, no nested
  cards: each section = heading (15px 600) + one-line description + rows.
- Row anatomy: label (14px 500) + description (12.5px muted) on the left,
  control on the right; row min-height 56px.
- Sections and controls:
  1. **Appearance** — theme segmented (System/Light/Dark); accent swatches
     (8 presets + custom hex); window finish segmented (Solid / Frosted /
     Acrylic) mapping to `acrylic` + opacity slider when not Solid;
     tint with wallpaper switch.
  2. **Library** — default library path field + Browse + Use default.
  3. **Playback** — default scale segmented; rate slider; master volume
     slider + mute switch; loop switch; audio-reactive switch; react to
     mouse switch.
  4. **Performance** — FPS cap field + presets (uncapped/30/60) + hint;
     battery FPS field + presets; render scale slider; battery static
     switch; GPU preference segmented; pause on fullscreen / game switches.
  5. **GNOME Shell (Linux only)** — existing integration card content.
  6. **About** — version, check for updates switch + latest version link,
     GitHub link, log folder, keyboard shortcuts, restart/stop engine.
- Glass preset chips and the old sidebar glass popover are removed from
  the UI. `glassPreset` / `glassOpacity` stay in `ManagerSettings` and in
  `sanitizeSettings` for backward compatibility; the window finish control
  writes `acrylic` and `glassOpacity`.

### 7.7 Overlays

- **OnboardingModal:** 520px dialog, progress dots, step title (display
  20px), body 14px, primary/secondary footer, skip text button.
- **ShortcutsModal:** 560px dialog, two-column kbd grid (`Kbd` primitive:
  mono 11.5px, `surface-3` fill, hairline, radius-sm, min-width 22px).
- **WorkshopView:** max-width 880px dialog, 2-column card grid, card =
  media frame + title + author/bytes + Install button; `installError`
  under the notice; focus trap + Escape unchanged.
- **DropOverlay:** full-stage scrim + dashed 2px accent border inset 16px,
  centered icon + "Drop to add to library" (display 22px).
- **ToastStack:** bottom-right, 320px max, `surface-2`, hairline,
  `shadow-overlay`, left tone bar 3px (success/warning/error/info), title
  13.5px 500, detail 12px muted, close icon.
- **Update banner:** inline row under header, `primary-tint` background,
  13px text, link + dismiss.

## 8. Copy and i18n

- English and Thai dictionaries keep exact key parity (`src/i18n.test.ts`).
- Apply `unslop`: sentence case, plain verbs, no filler, no emoji, no
  exclamation marks. Hints describe what the page does in one sentence.
- Buttons keep one verb through the whole flow ("Apply" → "Applied",
  "Download" → "Downloaded").
- New keys required (exact strings live in the tasks): `settings.windowFinish`,
  `settings.finishSolid`, `settings.finishFrosted`, `settings.finishAcrylic`,
  `settings.appearance`, `settings.library`, `settings.playback`,
  `settings.performance`, `settings.gnome`, `settings.about`,
  `lib.searchHint`, `lib.folderMeta`, `lib.playing`, `insp.meta`,
  `disp.wall`, `disp.meters`, `playlist.rotation`, `import.whatWorks`,
  `transport.nothingPlaying`.
- Existing keys may be rewritten only where the copy rules require it;
  every change updates both `en` and `th`.

## 9. Accessibility and quality floor

- Contrast contract in §4; focus ring 2px `--ring`, offset 2px on every
  interactive element; never remove outlines.
- Dialogs/drawer: focus trap, Escape closes, focus returns to opener
  (existing `useFocusTrap`). Rail on mobile: same.
- Hit targets: ≥ 32px desktop, ≥ 40px for primary transport controls,
  44px on touch layouts.
- `prefers-reduced-motion` and `prefers-reduced-transparency` respected.
- Keyboard: `/` focuses search, `Space` toggles pause when the library is
  not focused, existing shortcut list remains accurate.
- No horizontal overflow at the 880×600 minimum window; rail collapses
  under 1024px; grid drops to 2 columns under 720px, 1 column under 480px.
- Thai strings never clipped: buttons use `min-h` and allow wrapping to
  two lines in dialogs; nav labels truncate with title tooltip.

## 10. Constraints and non-goals

- Only `src/` and `package.json` / `bun.lock` change (plus docs/images,
  README, CHANGELOG in the final task). No Rust changes.
- New dependencies: exactly three `@fontsource-variable/*` packages
  (Anuphan, Bricolage Grotesque, JetBrains Mono); Inter is removed.
- Keep `ManagerSettings` fields and storage key `iris.settings.v1`;
  `sanitizeSettings` accepts every existing value.
- Keep all IPC calls, daemon behaviour, and component callback signatures
  (Sidebar drops `settings` / `onGlassChange` props only).
- Keep existing pure tests green: `settings.test.ts`, `onboarding.test.ts`,
  `fps.test.ts`, `workshop.test.ts`.

## 11. Review Focus (inputs likely to bite)

1. **Thai strings in tight controls** — long Thai labels in nav items,
   segmented controls and buttons must wrap or truncate, never overflow.
2. **Light theme contrast on tinted/selected rows** — `--primary-ink`,
   `--muted-foreground` and chips on `surface-2/3` must stay ≥ 4.5:1.
3. **Minimum window 880×600** — rail + header + transport must not push
   content off-screen or cause horizontal scroll.
4. **Long wallpaper names and deep paths** — truncate with tooltip; path
   in inspector wraps/truncates with copy button intact.
5. **Reduced motion / keyboard-only** — drawer, dialogs, focus rings and
   transport controls fully usable with keyboard and with motion disabled.

Each is pinned by a check in the owning task (see plan Review Focus).
