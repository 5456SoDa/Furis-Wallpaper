# Furis UI Redesign ("Gallery OS") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 0.3.1 "Aurora glass" dashboard look with "Gallery OS": a media-first, editorial, bilingual (EN/TH) interface with a new token system, typography, icon set, shell layout, and per-page compositions.

**Architecture:** Presentation-only rewrite of `src/`. A token/theme foundation (CSS variables + bundled fonts + contrast tests) lands first; primitives and icons second; then the shell (title bar, rail, stage header, transport) and each page/overlay is rewritten against the new primitives. All component props, callbacks, IPC calls, and `ManagerSettings` fields stay identical, so behaviour is unchanged while the visuals change.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4 (`@theme inline` tokens), Vite, Bun test (`bun:test`), Tauri v2 shell, `lucide-react`, `@fontsource-variable/{anuphan,bricolage-grotesque,jetbrains-mono}`.

**Spec:** `docs/superpowers/specs/2026-12-15-furis-ui-redesign-spec.md` (read it before Task 1; every hex value, type step, radius, layout number and page composition is defined there).

## Global Constraints

- Scope is `src/`, `package.json`, `bun.lock`, and (Task 12–13) `docs/images`, `README.md`, `CHANGELOG.md`. **No Rust, daemon, IPC, or Tauri config changes.**
- Environment: Windows, Git Bash, **no `bun` on PATH**. Use `npx --yes bun@1 test`, `npx --yes bun@1 add|remove`, `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build`. Cargo is only used in Task 13.
- Dependencies: add exactly `@fontsource-variable/anuphan@5.3.1`, `@fontsource-variable/bricolage-grotesque@5.3.2`, `@fontsource-variable/jetbrains-mono@5.3.1`; remove `@fontsource-variable/inter`. No other new packages.
- Keep `ManagerSettings` fields, storage key `iris.settings.v1`, and `sanitizeSettings` behaviour. `glassPreset`/`glassOpacity`/`acrylic` stay in storage; only the UI for them changes (Settings → Appearance → Window finish).
- Keep every component's props and callbacks except `Sidebar` dropping `settings` and `onGlassChange` (glass UI moves to Settings). Keep all IPC calls and store hooks untouched.
- All colours in `:root` / `.dark` semantic tokens are 6-digit hex (borders/tints may be `rgba`/`rgb`), so `src/theme.test.ts` can parse them.
- No emoji as icons or copy. No all-caps transforms. Thai strings never use letter-spacing or italic.
- Existing tests must stay green: `settings.test.ts`, `onboarding.test.ts`, `fps.test.ts`, `workshop.test.ts`, and `cargo test --offline -p furis --lib` (33) in Task 13.
- Every task ends with `npx --yes bun@1 test`, `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build`, and one commit.

## Review Focus

Inputs/conditions the spec implies but no unit test covers directly. Each line names the task that must check it:

1. **Thai strings in tight controls** — nav labels, segmented controls, buttons and chips must wrap or truncate, never overflow or clip. Checked in Tasks 3, 9, 11 (render both languages, inspect at 880×600 and 1280×800).
2. **Light-theme contrast on tinted/selected rows** — chips, active nav items and accent text on `surface-2/3` must stay ≥ 4.5:1. Pinned by `src/theme.test.ts` in Task 1; visually checked in Task 12.
3. **Minimum window 880×600** — rail, stage header and transport must not push content off-screen or cause horizontal scroll. Checked in Tasks 3, 4, 12.
4. **Long wallpaper names and deep paths** — titles truncate with tooltip; inspector path truncates with the copy button still reachable. Checked in Tasks 4, 5, 12.
5. **Keyboard-only and reduced motion** — drawer, dialogs, transport and rail usable with Tab/Enter/Escape and with `prefers-reduced-motion: reduce`. Checked in Tasks 3, 5, 10, 12.

## Skill Usage Plan

| Phase | Tasks | Skill | How it is used | Output |
|---|---|---|---|---|
| Planning | — | `writing-plans` | This plan + the spec it argues from | spec + plan docs |
| Research | — (done), Task 1 | `ui-ux-pro-max` | `--design-system` for "desktop live wallpaper manager media gallery immersive dark creative tool" (Minimalism/Swiss, neutral canvas, clear hierarchy) and domain queries `style`, `color`, `typography` (OLED dark, editorial grid, geometric sans); in Task 1 run `"focus visible keyboard" --domain ux` and `"icon button accessible label" --domain icons` for the primitives; read `references/pro-rules.md` before Task 12 | token decisions (folded into spec) + a11y checklist |
| Aesthetic direction | Tasks 1, 2, 4–10 | `frontend-design` | Two-pass method: token plan → critique against cliché defaults (violet wash, identical cards, all-caps eyebrows, mono labels) → build → self-critique each page against the spec. Typography/line-length/restraint rules | per-page critique notes in task reports |
| Minimal-change discipline | Tasks 2–10 | `ponytail` | Touch presentation only; do not refactor logic, hooks, or callbacks; smallest diff that meets the spec | diffs limited to markup/classes/new primitives |
| Test-first | Tasks 1, 9, 11 | `test-driven-development` | Write failing tests first for `theme.test.ts` (contrast contract), `i18n.test.ts` (key parity + placeholders), and `finishFor`/`applyFinish` helpers; record RED then GREEN | RED/GREEN logs in task reports |
| Copy | Task 11 | `unslop` | Rewrite UI copy (EN + TH) for sentence case, plain verbs, no filler, no emoji; check button/verb consistency | copy diff |
| Verification | Tasks 12, 13 | `verification-before-completion` | Run the full command list and record actual output before claiming done | verification log |
| Review | Tasks 12, 13 | `code-review`, `requesting-code-review`, `receiving-code-review` | Two-axis (Standards/Spec) review of the branch diff vs `main`; triage each finding before fixing | review reports + fix commits |
| Execution | all | `subagent-driven-development` (recommended) or `executing-plans` | Fresh subagent per task + fresh reviewer, or single-session execution | one commit per task |
| Release | Task 13 | `finishing-a-development-branch` | Merge/push/tag only after user confirmation | optional v0.4.0 |
| **Not used** | — | `taste` | Music-video aesthetic (angelcore/cloud-trance); wrong domain for desktop UI | — |
| **Not used** | — | `impeccable` | Installed entry is a catalog stub only (no skill content/CLI); its anti-patterns are already covered by `frontend-design` | — |
| **Not used** | — | `desktop-electron` | App is Tauri v2, not Electron | — |
| **Not used** | — | `enforce-rules-for-ui-tests`, `python-patterns`, `rust-anything`, `iwsdk-dev`, `taste`, `geo-map-compliance-guard`, `workbuddy-*` | Not applicable to this repo/task | — |

## File Structure

```
src/
  index.css                     tokens, base styles, utilities, keyframes (Task 1)
  main.tsx                      font imports (Task 1)
  settings.ts                   ACCENT_PRESETS, finishFor/applyFinish (Tasks 1, 9)
  theme.test.ts                 contrast contract over index.css tokens (Task 1)
  i18n.test.ts                  en/th parity + placeholder parity (Task 1)
  i18n.ts                       copy + new keys (Tasks 3–11)
  App.tsx                       shell wiring, accent surface targets (Tasks 1, 3, 10)
  components/
    ui/Primitives.tsx           Button, IconButton, Badge, SegmentedControl, Switch,
                                Kbd, Slider, Field, EmptyState, ErrorBanner (Task 2)
    ui/Icons.tsx                FurisMark + Nav* glyphs + existing icons, stroke 1.75 (Task 2)
    TitleBar.tsx                window chrome (Task 3)
    Sidebar.tsx                 rail (Task 3)
    TopBar.tsx                  stage header + scope selector (Task 3)
    NowPlayingBar.tsx           transport strip (Task 3)
    LibraryView.tsx             gallery toolbar, cards, list (Task 4)
    InspectorPanel.tsx          inspector drawer (Task 5)
    DisplaySelector.tsx         wall + meters (Task 6)
    PlaylistPanel.tsx           queue + rotation (Task 7)
    ImportLink.tsx              import form + rules (Task 8)
    SettingsPanel.tsx           indexed settings sections (Task 9)
    OnboardingModal.tsx, ShortcutsModal.tsx, WorkshopView.tsx,
    DropOverlay.tsx, ToastStack.tsx  overlays (Task 10)
docs/images/*.png               refreshed screenshots (Task 12)
README.md, CHANGELOG.md         screenshot note + Unreleased entry (Task 12)
```

---

### Task 1: Theme foundation — fonts, tokens, contrast and parity tests

**Files:**
- Modify: `package.json`, `bun.lock`
- Modify: `src/main.tsx`
- Modify: `src/index.css`
- Modify: `src/settings.ts`, `src/App.tsx` (two surface hex constants only)
- Create: `src/theme.test.ts`, `src/i18n.test.ts`

**Interfaces:**
- Consumes: spec §3–§5 token tables; existing `contrastRatio` export from `src/settings.ts`; existing `en`/`th` dictionaries in `src/i18n.ts`.
- Produces: CSS variables `--font-display`, `--font-sans`, `--font-mono`; colour tokens from spec §4; type tokens `--text-display|title|heading|body|small|caption|label` and matching `--lh-*`; `--radius-xs|sm|md|lg|xl|full`; `--dur-fast|base|slow`; `--ease-out`; `--rail-w`, `--rail-w-collapsed`, `--titlebar-h`, `--transport-h`, `--inspector-w`, `--content-max`; Tailwind utilities via `@theme inline`: `font-display`, `text-faint-foreground`, `bg-scrim`, `rounded-xl`; test scripts `src/theme.test.ts`, `src/i18n.test.ts`.

- [ ] **Step 1: Install the three font packages and remove Inter**

Run:
```bash
npx --yes bun@1 add @fontsource-variable/anuphan@5.3.1 @fontsource-variable/bricolage-grotesque@5.3.2 @fontsource-variable/jetbrains-mono@5.3.1
npx --yes bun@1 remove @fontsource-variable/inter
ls node_modules/@fontsource-variable/anuphan/*.css node_modules/@fontsource-variable/bricolage-grotesque/*.css node_modules/@fontsource-variable/jetbrains-mono/*.css
```
Expected: three packages in `dependencies`, Inter gone, and the CSS file list shows which entry points exist. Record the exact `font-family` names and subset CSS files found (for example `index.css`, `thai.css`, `latin.css`).

- [ ] **Step 2: Write the failing contrast contract test**

Create `src/theme.test.ts`:
```ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { contrastRatio } from "./settings";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(selector);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open, close);
};
const token = (text: string, name: string) => {
  const match = text.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`missing hex token --${name}`);
  return match[1]!;
};

const REQUIRED = ["background","surface-1","surface-2","surface-3","surface-4","foreground","muted-foreground","faint-foreground","primary","primary-foreground","primary-ink","success","warning","destructive"];

describe.each([["light", ":root {"], ["dark", ".dark"]] as const)("%s theme contrast", (_name, selector) => {
  const tokens = block(selector);
  test("defines every required hex token", () => {
    for (const name of REQUIRED) expect(token(tokens, name)).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
  test("foreground reads at 7:1 on background and surface-2", () => {
    expect(contrastRatio(token(tokens, "foreground"), token(tokens, "background"))).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(token(tokens, "foreground"), token(tokens, "surface-2"))).toBeGreaterThanOrEqual(7);
  });
  test("secondary and accent text read at 4.5:1", () => {
    expect(contrastRatio(token(tokens, "muted-foreground"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "primary-ink"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "primary-foreground"), token(tokens, "primary"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token(tokens, "destructive"), token(tokens, "surface-1"))).toBeGreaterThanOrEqual(4.5);
  });
});
```
Run: `npx --yes bun@1 test src/theme.test.ts` — expected FAIL (missing hex token `--surface-4` or similar).

- [ ] **Step 3: Write the i18n parity guard**

Create `src/i18n.test.ts`:
```ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./i18n.ts", import.meta.url), "utf8");
const keysOf = (start: string) => {
  const from = source.indexOf(start);
  const to = source.indexOf("\n};", from);
  const body = source.slice(from, to);
  return [...body.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]!);
};
const en = keysOf("const en = {");
const th = keysOf("const th: Record<TranslationKey, string> = {");
const placeholders = (key: string) => {
  const at = source.indexOf(`"${key}":`);
  const line = source.slice(at, source.indexOf("\n", at));
  return [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
};

describe("i18n dictionaries", () => {
  test("en and th have the same keys", () => {
    expect(th.length).toBeGreaterThan(400);
    expect([...th].sort()).toEqual([...en].sort());
  });
  test("no empty strings and matching placeholders", () => {
    for (const key of en) {
      expect(placeholders(key).length).toBeGreaterThanOrEqual(0);
      const occurrences = [...source.matchAll(new RegExp(`"${key.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}":\\s*"([^"]*)"`, "g"))].map((m) => m[1]!);
      expect(occurrences.length).toBe(2);
      expect(occurrences[0]!.trim().length).toBeGreaterThan(0);
      expect(occurrences[1]!.trim().length).toBeGreaterThan(0);
      const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
      expect(vars(occurrences[0]!)).toBe(vars(occurrences[1]!));
    }
  });
});
```
Run: `npx --yes bun@1 test src/i18n.test.ts` — expected PASS on the current dictionary (it is a guard for Tasks 3–11). If it fails because of an existing key mismatch, fix the test's key parsing (not the dictionaries) and report.

- [ ] **Step 4: Rewrite `src/index.css` tokens**

Replace the `:root` and `.dark` token blocks with the exact values from spec §3–§5 (fonts, type scale, colours for Dark/Paper, radii, spacing, motion, layout widths). Keep `@custom-variant dark`, `@theme inline` (add `--font-display`, `--color-faint-foreground`, `--color-scrim`, `--radius-xl`, `--font-mono`), base rules (`:lang(th)` sets `--lh-body: 1.7`, `letter-spacing: 0`, titles 1.35; `em, i` normal), focus-visible ring, scrollbar, reduced-motion rule. Keep `.glass-chrome`, `.glass-panel`, `.glass-overlay`, `.drawer-in`, `.mini-eq-bar`, `.furis-window`, `.studio-ambient` defined against the new tokens so the app still renders coherently until later tasks replace their usages. Rename `@keyframes lumora-drawer-in` → `furis-drawer-in` and point `.drawer-in` at it.

- [ ] **Step 5: Update `src/main.tsx` font imports**

Remove the Inter import. Add imports for the three new families using the entry points recorded in Step 1 so that **both Thai and Latin subsets of Anuphan** are loaded (for example `import "@fontsource-variable/anuphan"` plus the thai subset file if separate; same for Bricolage Grotesque and JetBrains Mono). If the `font-family` names differ from `Anuphan Variable` / `Bricolage Grotesque Variable` / `JetBrains Mono Variable`, update the three font stacks in `src/index.css` to match.

- [ ] **Step 6: Update accent presets and runtime surface targets**

In `src/settings.ts`: replace `ACCENT_PRESETS` with the eight rows in spec §4 (Furis `""`, Cobalt `#2F6BFF`, Teal `#0E9F8E`, Moss `#4D7C0F`, Amber `#C2701A`, Rose `#D6426A`, Plum `#8B5CF6`, Slate `#64748B`) and update the comment on `accentColor`. In `src/App.tsx` accent effect: change the surface constants to `dark ? "#101218" : "#FBFAF7"`.

- [ ] **Step 7: Run the tests and build**

Run:
```bash
npx --yes bun@1 test
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build
```
Expected: all test files pass (theme, i18n, settings, onboarding, fps, workshop), tsc exit 0, vite build exit 0.

- [ ] **Step 8: Commit**

```bash
git add package.json bun.lock src/main.tsx src/index.css src/settings.ts src/App.tsx src/theme.test.ts src/i18n.test.ts
git commit -m "feat(ui): add Gallery OS tokens, bilingual font stack and contrast tests"
```

---

### Task 2: UI primitives and icon set

**Files:**
- Modify: `src/components/ui/Primitives.tsx`
- Modify: `src/components/ui/Icons.tsx`

**Interfaces:**
- Consumes: Task 1 tokens/utilities.
- Produces (existing names kept, new ones added):
  - `Button` — variants `primary | secondary | outline | ghost | destructive`; sizes `sm` (h-7 px-3 text-xs), `md` (h-[34px] px-4 text-sm), `lg` (h-10 px-5 text-sm); `rounded-[var(--radius-md)]`, weight 500.
  - `IconButton({ label, variant?: "ghost" | "secondary", size?: "sm" | "md", className?, ...buttonProps })` — square 32/36, `aria-label={label}`, `title={label}`.
  - `Badge` — same props; pill radius, 11.5px, weight 500, tones neutral/accent/success/warning/danger.
  - `SegmentedControl<T>` — same generic props; track `surface-2`, active thumb `surface-1` with hairline and `--shadow-pop` on dark.
  - `Switch` — same props; track `surface-4`, checked `primary`.
  - `EmptyState`, `ErrorBanner` — same props; new visuals (`ErrorBanner` uses `destructive-tint` background + hairline).
  - `Kbd({ children })` — mono 11.5px, `surface-3`, hairline, radius-sm, min-w-[22px], centered.
  - `Slider({ label, value, min, max, step, onChange, format? })` — labelled range input with value readout in mono, accent track via `accent-color`.
  - `Field({ id, label, hint?, error?, children })` — label (12px muted), control slot, hint/error (12px).
  - `Icons.tsx`: `FurisMark({ size = 28, className })` (aperture/iris glyph per spec §5), `NavLibrary`, `NavDisplays`, `NavPlaylist`, `NavImport`, `NavSettings` (24px grid, 1.75 stroke, default size 18). `baseProps` strokeWidth becomes 1.75. Remove `IrisMark` and update every usage (grep `IrisMark`).

- [ ] **Step 1: Rewrite `Primitives.tsx`** with the classes above (keep every existing export and prop signature; add `IconButton`, `Kbd`, `Slider`, `Field`).
- [ ] **Step 2: Rewrite `Icons.tsx`** — add `FurisMark` and the five nav glyphs; change `baseProps` stroke width to 1.75; delete `IrisMark`.
- [ ] **Step 3: Update `IrisMark` usages** — `grep -rn "IrisMark" src/` and replace with `FurisMark` (same props).
- [ ] **Step 4: Verify** — `node node_modules/typescript/bin/tsc --noEmit`; `npx --yes bun@1 test`; `node node_modules/vite/bin/vite.js build` (all exit 0).
- [ ] **Step 5: Commit**

```bash
git add src/components/ui/Primitives.tsx src/components/ui/Icons.tsx src/components
git commit -m "feat(ui): rebuild primitives and icon set for Gallery OS"
```

---

### Task 3: Shell — TitleBar, Rail, Stage header, Transport

**Files:**
- Modify: `src/components/TitleBar.tsx`, `src/components/Sidebar.tsx`, `src/components/TopBar.tsx`, `src/components/NowPlayingBar.tsx`, `src/App.tsx`
- Modify: `src/i18n.ts` (add `transport.nothingPlaying`, `nav.enginePopover` keys in en + th)

**Interfaces:**
- Consumes: Task 2 `FurisMark`, `Nav*`, `IconButton`, `SegmentedControl`, `Badge`.
- Produces: `Sidebar` props lose `settings` and `onGlassChange` (all other props unchanged); `TopBar`, `NowPlayingBar`, `TitleBar` props unchanged; `App.tsx` no longer passes glass props to `Sidebar` and removes the old duplicate scope chip from `NowPlayingBar` usage (the component still receives `scope` for its meta line but does not render a scope selector).

- [ ] **Step 1: TitleBar** — 40px bar, `FurisMark` 18px + "Furis" wordmark (display font 600 13px) + "Live wallpaper" caption (hidden < 640px); window buttons 40×32 using lucide at 1.5 stroke; close hover `#D92B2B` white glyph; keep `data-tauri-drag-region`, `role="banner"`, and browser-preview `return null`.
- [ ] **Step 2: Sidebar (rail)** — width `var(--rail-w)` / `var(--rail-w-collapsed)`, brand block (mark 28 + "Furis" + "Live wallpaper"), five nav items using `NavLibrary/NavDisplays/NavPlaylist/NavImport/NavSettings` with active bar + `surface-3` fill, count badges, bottom engine status row (dot + label; opens the existing engine popover with outputs/telemetry/restart), theme cycle and shortcuts buttons. Remove the glass popover and its props. Keep mobile drawer + focus trap + Escape behaviour. Keep `aria-current="page"` on the active item.
- [ ] **Step 3: TopBar (stage header)** — title in `font-display` (`--text-display`) + hint (`--text-caption` muted); right: scope `SegmentedControl` (All displays + up to 3 monitors, select when more) + Apply button when `canApply`; mobile nav button < 900px. Remove `glass-chrome`.
- [ ] **Step 4: NowPlayingBar (transport)** — 60px sticky strip per spec §6: equaliser, title, mono meta (target + resolution), playlist countdown chip, mute toggle + volume slider (hidden < 1100px), pause/resume, next, clear; idle state renders the 40px `transport.nothingPlaying` row. Keep all callbacks and the log-folder error link behaviour.
- [ ] **Step 5: App.tsx** — adjust layout classes for rail + stage (`min-w-0`, stage padding `px-6 py-6` with `max-w-[var(--content-max)] mx-auto`), remove `settings`/`onGlassChange` from `<Sidebar>`, keep `setWindowGlass` effect and `--wallpaper-tint`.
- [ ] **Step 6: Verify** — tsc, bun test, vite build; grep `glass-chrome` (should only remain in `index.css` aliases) and `onGlassChange` (no hits).
- [ ] **Step 7: Commit**

```bash
git add src/components/TitleBar.tsx src/components/Sidebar.tsx src/components/TopBar.tsx src/components/NowPlayingBar.tsx src/App.tsx src/i18n.ts
git commit -m "feat(ui): replace the dashboard shell with rail, stage header and transport strip"
```

---

### Task 4: LibraryView

**Files:**
- Modify: `src/components/LibraryView.tsx`, `src/i18n.ts`

**Interfaces:**
- Consumes: Task 2 primitives/icons, Task 3 shell spacing.
- Produces: unchanged `LibraryViewProps`; new i18n keys `lib.searchHint`, `lib.folderMeta` (en/th). All existing behaviour (openFolder, filters, search, sort, virtual grid, list view, slideshow builder, favourites, workshop entry, drop, refreshKey, onFolderChange) stays.

- [ ] **Step 1: Toolbar** — breadcrumb path, search field with `/` `Kbd` hint, filter `SegmentedControl` with counts, sort menu, grid/list `SegmentedControl` of icon buttons.
- [ ] **Step 2: Grid cards** — media card per spec §7.1 (16:10 frame, scrim, title, mono meta, hover/focus quick actions Apply / Add to playlist / Favorite, active accent ring + Playing chip); folder card `surface-2` tile with glyph + name + `lib.folderMeta`; scene/package preview or kind glyph. Keep virtualisation.
- [ ] **Step 3: List rows** — 56px rows with 64×40 thumb, name, kind chip, mono meta, trailing actions.
- [ ] **Step 4: States** — skeleton cards, `EmptyState`, `ErrorBanner`, truncated notice row. Remove `glass-panel`/`glass-overlay` usage in this file.
- [ ] **Step 5: Verify** — tsc, bun test, vite build; check long names truncate (`truncate` + `title`).
- [ ] **Step 6: Commit**

```bash
git add src/components/LibraryView.tsx src/i18n.ts
git commit -m "feat(ui): rebuild the library as a media-first gallery"
```

---

### Task 5: InspectorPanel drawer

**Files:**
- Modify: `src/components/InspectorPanel.tsx`, `src/i18n.ts`

**Interfaces:**
- Consumes: Task 2 primitives (`IconButton`, `SegmentedControl`, `Slider`, `Field`, `Kbd`), Task 1 tokens.
- Produces: unchanged `InspectorPanelProps`; i18n key `insp.meta` (en/th).

- [ ] **Step 1: Drawer shell** — 380px right overlay, `surface-1`, hairline left edge, `shadow-overlay`, `drawer-in`, backdrop `bg-scrim` (the backdrop lives in `App.tsx` today; keep it there and restyle). Keep focus trap and `useEffect` for `allowMediaPath` and `mediaFailed`.
- [ ] **Step 2: Content** — header (kind glyph + label + close `IconButton` with `insp.close`), 16:10 preview, title (`--text-title`), 2-column meta grid with mono values (`insp.meta` label), path row with copy button, playback controls (scale segmented, volume slider, mute switch, rate slider), pinned bottom actions (Apply primary, Favorite, Add to playlist, Reveal).
- [ ] **Step 3: Verify** — tsc, bun test, vite build.
- [ ] **Step 4: Commit**

```bash
git add src/components/InspectorPanel.tsx src/i18n.ts
git commit -m "feat(ui): restyle the inspector drawer as a catalogue entry"
```

---

### Task 6: Displays

**Files:**
- Modify: `src/components/DisplaySelector.tsx`, `src/i18n.ts`

**Interfaces:**
- Consumes: Task 2 primitives; existing `telemetry`, `cpuHistory`, `wallpapers`, `monitors`, `selected`, `onSelect`, `onPauseTarget`, `onClearTarget`, `pending`, `thumbnails`.
- Produces: unchanged `DisplaySelectorProps`; new keys `disp.wall`, `disp.meters` (en/th).

- [ ] **Step 1: Wall canvas** — proportional monitor cards inside a `surface-1` panel with a faint dot grid (`radial-gradient` background), live thumbnails, connector + resolution (mono), state chip, inline pause/resume; click selects scope.
- [ ] **Step 2: Display rows** — per-display assigned wallpaper title, state, Pause / Clear actions.
- [ ] **Step 3: Meters panel** — CPU/RAM sparklines with mono values, network, power source, engine status with Restart / Stop; remove the old KPI cards (`1 output`, CPU card, Memory card) and the `ramHistory` leftovers already gone.
- [ ] **Step 4: Verify** — tsc, bun test, vite build.
- [ ] **Step 5: Commit**

```bash
git add src/components/DisplaySelector.tsx src/i18n.ts
git commit -m "feat(ui): rebuild displays as a monitor wall with a meters panel"
```

---

### Task 7: Playlist

**Files:**
- Modify: `src/components/PlaylistPanel.tsx`, `src/i18n.ts`

**Interfaces:**
- Consumes: Task 2 primitives; existing props (`playlist`, `enabled`, `intervalSeconds`, `shuffle`, `onNext`, `onToggleEnabled`, `onIntervalChange`, `onShuffleChange`, `onRemove`, `onClear`, `recent`, `onAdd`, favourites, etc. — keep the exact current `PlaylistPanelProps`).
- Produces: unchanged props; new key `playlist.rotation` (en/th).

- [ ] **Step 1: Queue** — rows with grip, mono index, thumb, title, kind + duration caption, remove button; current item accent bar + countdown chip; empty state with two actions.
- [ ] **Step 2: Rotation column** — enabled switch, interval segmented (5m/15m/30m/1h + custom minutes input), shuffle switch, Next now button.
- [ ] **Step 3: Recently applied** — compact list (max 8) with `+` add buttons.
- [ ] **Step 4: Verify** — tsc, bun test, vite build.
- [ ] **Step 5: Commit**

```bash
git add src/components/PlaylistPanel.tsx src/i18n.ts
git commit -m "feat(ui): rebuild playlist as a queue with a rotation panel"
```

---

### Task 8: Import

**Files:**
- Modify: `src/components/ImportLink.tsx`, `src/i18n.ts`

**Interfaces:**
- Consumes: Task 2 primitives; existing props (`language`, `onImported` etc. — keep current `ImportLinkProps`).
- Produces: unchanged props; new key `import.whatWorks` (en/th).

- [ ] **Step 1: Form card** — heading, URL `Field` with link glyph, primary Download button, downloading/success/error states inline, success card with kind chip, name, size, "Open folder" and "Apply now".
- [ ] **Step 2: What works panel** — check/cross rows per spec §7.5.
- [ ] **Step 3: Verify** — tsc, bun test, vite build.
- [ ] **Step 4: Commit**

```bash
git add src/components/ImportLink.tsx src/i18n.ts
git commit -m "feat(ui): rebuild the import page with a rules panel"
```

---

### Task 9: Settings

**Files:**
- Modify: `src/components/SettingsPanel.tsx`, `src/i18n.ts`, `src/settings.ts`, `src/settings.test.ts`

**Interfaces:**
- Consumes: Task 2 primitives; existing `SettingsPanelProps`.
- Produces:
  - `export type WindowFinish = "solid" | "frosted" | "acrylic";`
  - `export function finishFor(settings: Pick<ManagerSettings, "acrylic" | "glassOpacity">): WindowFinish` — `!acrylic → "solid"`, `glassOpacity >= 0.8 → "acrylic"`, otherwise `"frosted"`.
  - `export function finishPatch(finish: WindowFinish): { acrylic: boolean; glassOpacity: number }` — `solid → { acrylic: false, glassOpacity: 0.8 }`, `frosted → { acrylic: true, glassOpacity: 0.62 }`, `acrylic → { acrylic: true, glassOpacity: 0.85 }`.
  - New i18n keys: `settings.windowFinish`, `settings.finishSolid`, `settings.finishFrosted`, `settings.finishAcrylic`, `settings.appearance`, `settings.library`, `settings.playback`, `settings.performance`, `settings.gnome`, `settings.about` (en/th).

- [ ] **Step 1: Write failing tests for the finish helpers** in `src/settings.test.ts`:
```ts
test("window finish maps to acrylic and opacity", () => {
  expect(finishFor({ acrylic: false, glassOpacity: 0.8 })).toBe("solid");
  expect(finishFor({ acrylic: true, glassOpacity: 0.62 })).toBe("frosted");
  expect(finishFor({ acrylic: true, glassOpacity: 0.85 })).toBe("acrylic");
  expect(finishPatch("solid")).toEqual({ acrylic: false, glassOpacity: 0.8 });
  expect(finishPatch("frosted")).toEqual({ acrylic: true, glassOpacity: 0.62 });
  expect(finishPatch("acrylic")).toEqual({ acrylic: true, glassOpacity: 0.85 });
});
```
Run `npx --yes bun@1 test src/settings.test.ts` — expected FAIL (functions missing).

- [ ] **Step 2: Implement the helpers** in `src/settings.ts`; re-run the test → PASS.
- [ ] **Step 3: Rewrite `SettingsPanel.tsx`** — two columns: sticky section index (Appearance, Library, Playback, Performance, GNOME Shell [Linux only], About) + content column (max-w-[720px]) of flat sections separated by hairlines, rows 56px min with label/description left and control right. Controls per spec §7.6, including theme segmented, accent swatch grid (`ACCENT_PRESETS` + custom hex field), window finish segmented + opacity slider (writes via `finishPatch`), tint switch, path field + Browse/Default, playback controls, FPS/battery/render/GPU/pause switches, existing GNOME card, About rows (version, update switch, link, log folder, shortcuts, restart/stop). Remove the glass preset chips; keep every existing setting writing through `patch(...)`/`onChange`.
- [ ] **Step 4: Verify** — tsc, bun test, vite build.
- [ ] **Step 5: Commit**

```bash
git add src/components/SettingsPanel.tsx src/i18n.ts src/settings.ts src/settings.test.ts
git commit -m "feat(ui): rebuild settings as an indexed, flat-panel page"
```

---

### Task 10: Overlays — Onboarding, Shortcuts, Workshop, DropOverlay, ToastStack, update banner

**Files:**
- Modify: `src/components/OnboardingModal.tsx`, `src/components/ShortcutsModal.tsx`, `src/components/WorkshopView.tsx`, `src/components/DropOverlay.tsx`, `src/components/ToastStack.tsx`, `src/App.tsx` (update banner + drawer backdrop)
- Modify: `src/i18n.ts` if a new label is needed

**Interfaces:**
- Consumes: Task 2 primitives (`Kbd`, `IconButton`, `Button`, `Badge`).
- Produces: unchanged props for all five components; focus trap + Escape behaviour unchanged.

- [ ] **Step 1: OnboardingModal** — 520px dialog, progress dots, display title, 14px body, footer buttons, skip text button; keep focus trap, step logic, folder picker.
- [ ] **Step 2: ShortcutsModal** — 560px dialog, two-column `Kbd` grid; keep data.
- [ ] **Step 3: WorkshopView** — max-w-[880px] dialog, 2-column card grid per spec §7.7, `installError` under notice, focus trap + Escape unchanged.
- [ ] **Step 4: DropOverlay + ToastStack** — per spec §7.7 (tone bar, shadow-overlay, 320px).
- [ ] **Step 5: Update banner + drawer backdrop in App.tsx** — `primary-tint` row under the header; drawer backdrop uses `bg-scrim`.
- [ ] **Step 6: Verify** — tsc, bun test, vite build; grep `glass-panel|glass-overlay|glass-chrome` in `src/components` returns no hits (aliases in `index.css` may stay for now).
- [ ] **Step 7: Commit**

```bash
git add src/components/OnboardingModal.tsx src/components/ShortcutsModal.tsx src/components/WorkshopView.tsx src/components/DropOverlay.tsx src/components/ToastStack.tsx src/App.tsx src/i18n.ts
git commit -m "feat(ui): restyle dialogs, drop overlay and toasts"
```

---

### Task 11: Copy pass (unslop) and accessibility audit

**Files:**
- Modify: `src/i18n.ts` (both dictionaries), any component whose `aria-label`/`title` still uses a stale key or raw English.

**Interfaces:**
- Consumes: `unslop` rules; spec §8–§9.
- Produces: final copy for all new and changed strings; `src/i18n.test.ts` stays green.

- [ ] **Step 1: Copy audit** — scan `src/i18n.ts` for AI tells (filler, hedging, "seamlessly", "effortlessly", em dashes in strings, exclamation marks, emoji, title-case button labels) and rewrite affected strings in both `en` and `th` per `unslop` (sentence case, plain verbs, one verb per flow, no emoji). Keep every key and `{placeholder}`.
- [ ] **Step 2: Accessibility sweep** — every icon-only button has `aria-label`; focus-visible ring visible on rail, transport, cards, segmented controls, switches, sliders; dialogs keep `role="dialog"` + `aria-modal` + focus trap; transport controls ≥ 40px; `:lang(th)` rules verified.
- [ ] **Step 3: Verify** — `npx --yes bun@1 test` (i18n parity + all suites), `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vite/bin/vite.js build`.
- [ ] **Step 4: Commit**

```bash
git add src/i18n.ts src/components src/App.tsx
git commit -m "chore(ui): plain-language copy pass and accessibility sweep"
```

---

### Task 12: Visual QA, screenshots and docs

**Files:**
- Modify: `docs/images/studio.png`, `displays.png`, `playlist.png`, `settings.png`, `import-url.png`
- Modify: `README.md` (screenshot note), `CHANGELOG.md` (`[Unreleased]` entry)

**Interfaces:**
- Consumes: all prior tasks; `ui-ux-pro-max` `references/pro-rules.md` pre-delivery checklist.
- Produces: fresh screenshots from the new UI, README note updated (remove "earlier UI revision" if screenshots are fresh), CHANGELOG `[Unreleased]` → "Redesigned interface: Gallery OS…".

- [ ] **Step 1: Run the pre-delivery checklist** from `ui-ux-pro-max/references/pro-rules.md` and the five Review Focus items (Thai at 880×600 and 1280×800, light and dark theme, long names, keyboard-only, reduced motion).
- [ ] **Step 2: Build and launch the app** — `node node_modules/vite/bin/vite.js build`, then build the release shell with `CARGO_NET_OFFLINE=true node node_modules/@tauri-apps/cli/tauri.js build --no-bundle --config '{"build":{"beforeBuildCommand":""}}'` and run `target/release/furis.exe`. If the environment cannot show a GUI, capture the five pages from a Vite dev server with the browser preview instead and note the difference; if neither is possible, leave the screenshots and report it.
- [ ] **Step 3: Replace the five screenshots** with 1280×800 (or window-sized) captures of Library, Displays, Playlist, Settings, Import in dark theme; inspect each with an image viewer; keep each file under ~400 KB.
- [ ] **Step 4: Update `README.md`** screenshot note and `CHANGELOG.md` `[Unreleased]` entry.
- [ ] **Step 5: Verify** — tsc, bun test, vite build; `git status` clean of temp files.
- [ ] **Step 6: Commit**

```bash
git add docs/images README.md CHANGELOG.md
git commit -m "docs: refresh screenshots and changelog for the redesigned UI"
```

---

### Task 13: Final verification, review and release gate

**Files:** none unless review finds issues.

**Interfaces:**
- Consumes: everything above; `verification-before-completion`, `code-review`, `requesting-code-review`.

- [ ] **Step 1: Full verification** (from repo root, sequential):
```bash
npx --yes bun@1 test
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build
cargo fmt --all -- --check
cargo test --offline -p furis --lib
cargo test --offline --lib
cargo check --workspace --offline
```
Expected: bun tests all pass; tsc exit 0; vite build exit 0; fmt clean; furis 33 passed; engine suites pass; check ok.
- [ ] **Step 2: Two-axis review** — dispatch the `code-review` Standards + Spec sub-agents on the branch diff vs `main` (spec = the redesign spec); triage findings with `receiving-code-review`; fix and re-review until approved.
- [ ] **Step 3: Release gate (only after user confirms)** — bump `0.4.0` in `Cargo.toml`, `src-tauri/Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`; run `cargo check --workspace --offline` to refresh `Cargo.lock`; commit; merge to `main`; `git push origin main`; tag `v0.4.0`; push tag; confirm the Binaries workflow succeeds. If the user does not want a release yet, stop after the review and report.

---

## Self-Review

- **Spec coverage:** §2 direction → Tasks 1–10; §3 typography → Task 1 (+ Task 11 Thai audit); §4 colour → Task 1 (contract test) + Task 9 (accent swatches, finish); §5 space/radius/icons/motion → Tasks 1–2; §6 shell → Task 3; §7.1–7.7 → Tasks 4–10; §8 copy → Task 11; §9 a11y → Tasks 3, 5, 10, 11, 12; §10 constraints → Global Constraints; §11 review focus → checks in Tasks 1, 3, 4, 5, 9, 10, 11, 12.
- **Type consistency:** `FurisMark`, `IconButton`, `Kbd`, `Slider`, `Field` defined in Task 2 and referenced identically later; `WindowFinish`, `finishFor`, `finishPatch` defined in Task 9 and tested in the same task; i18n keys listed once in Task 9 and used in the same task; `Sidebar` prop removal is applied in the same Task 3 where `App.tsx` is edited.
- **Proportion:** the spec carries every token value and layout rule; the plan names files, signatures, commands and checks instead of repeating component code.
- **Review Focus tests:** contrast contract (Task 1), i18n parity/placeholders (Task 1), window finish helpers (Task 9), plus explicit visual checks for Thai, 880×600, long names and keyboard/reduced-motion in Tasks 3, 4, 5, 10, 12.
