# Pulse API — Mono themes (standalone replication guide)

This guide adds the four **mono themes** from Aether Studio to the standalone **Pulse API** app
(Studio + Dashboard only, no IDE):

| Theme id | Name | Feel | Accent | Dashboard panels |
|---|---|---|---|---|
| `mono-graphite` | Graphite Mono | Pure neutral grays | White `#f4f4f5` | Graphite layout: outcomes + segment bar, compact summary cards, 7‑day runs trend, request‑methods wheel |
| `mono-slate` | Slate | Cool blue‑gray | Steel blue `#8ea6c8` | Pearl layout: outcomes + segment bar, "Recorded runs by day" bars, summary cards |
| `mono-ink` | Mono Ink | True black and white | White `#ffffff` | **Combined**: every panel from all layouts, each in its own grid slot |
| `mono-stone` | Warm Stone | Warm taupe grays | Sand `#d6b48f` | Glass layout: outcomes ring, "Most used APIs" (day picker, counters, top‑API bars), summary cards |

All four share the same look and motion:

- **Frosted glass panels** over a **static** two‑spot haze (the background never moves).
- **Dim rotating edge light** around the Studio workspace (one turn every **30 s**).
- **Soft light beam** sweeping across the Studio workspace and behind the Dashboard. Its centre
  **drifts** around the panel (loop every **80 s**), so it is never pinned to the middle.
- **Slow sheen** across primary buttons (every 4 s).
- **Muted colour**: HTTP method labels are plain gray, charts and the method wheel are drawn in grays,
  status colours are desaturated.
- No cursor‑following light (it was removed on purpose).
- With `prefers-reduced-motion: reduce`, all motion stops and the beam is hidden.

Everything below is keyed on `html[data-theme^="mono-"]`, which Pulse already sets from its own
theme picker (`document.documentElement.setAttribute("data-theme", theme)`).

> Source of truth: in Aether Studio the same rules live in `pulse/src/styles.css` under
> "Mono themes from the IDE", keyed on `html[data-ide-theme^="mono-"]` because there the IDE picks
> the theme. For the standalone app, use `data-theme` as below.

---

## 1. Register the theme ids — `src/types.ts`

```ts
export type ThemeMode =
  | "blue" | "dark" | "light" | "glass" | "pearl" | "graphite" | "apple-dark"
  | "mono-graphite" | "mono-slate" | "mono-ink" | "mono-stone";
```

## 2. Add them to the theme picker — `src/components/SettingsModal.tsx`

Append to `THEME_PRESETS`:

```ts
  {
    id: "mono-graphite",
    name: "Graphite Mono",
    badge: "MONO",
    desc: "Pure neutral grays, white buttons and gray-only charts",
    bg: "#0b0b0c",
    sidebarBg: "#18181b",
    cardBg: "#232327",
    accent: "#f4f4f5",
    textColor: "#f4f4f5",
    textMute: "#8b8b93",
  },
  {
    id: "mono-slate",
    name: "Slate",
    badge: "MONO",
    desc: "Cool blue-gray with one soft steel-blue accent",
    bg: "#0a0d12",
    sidebarBg: "#141921",
    cardBg: "#1d2430",
    accent: "#8ea6c8",
    textColor: "#e8edf4",
    textMute: "#7d8a9c",
  },
  {
    id: "mono-ink",
    name: "Mono Ink",
    badge: "MONO",
    desc: "True black and white; the effects carry the style",
    bg: "#000000",
    sidebarBg: "#0e0e0e",
    cardBg: "#1a1a1a",
    accent: "#ffffff",
    textColor: "#ffffff",
    textMute: "#7a7a7a",
  },
  {
    id: "mono-stone",
    name: "Warm Stone",
    badge: "MONO",
    desc: "Warm taupe grays with a muted sand accent",
    bg: "#0e0c0b",
    sidebarBg: "#1e1b19",
    cardBg: "#2a2623",
    accent: "#d6b48f",
    textColor: "#f3eee9",
    textMute: "#8f857c",
  },
```

## 3. Treat them as dark — `src/App.tsx`

The quick theme button picks its icon from the theme. Show the moon for mono themes too:

```tsx
) : theme === "dark" || theme === "graphite" || theme === "glass" || theme === "apple-dark" || theme.startsWith("mono-") ? (
```

## 4. Give each theme its own Dashboard panels

### 4a. `src/App.tsx` — choose panels and tone from the theme

Above `export default function App`:

```ts
// Dashboard panels per theme. "combined" = every layout's panels together.
const OVERVIEW_BY_THEME: Partial<Record<ThemeMode, "glass" | "pearl" | "graphite" | "combined">> = {
  glass: "glass",
  pearl: "pearl",
  graphite: "graphite",
  "mono-graphite": "graphite",
  "mono-slate": "pearl",
  "mono-stone": "glass",
  "mono-ink": "combined",
};
```

Where `<DashboardView` is rendered, replace the `overviewStyle` prop and add `monoTone`:

```tsx
<DashboardView
  overviewStyle={OVERVIEW_BY_THEME[theme]}
  monoTone={theme.startsWith("mono-")}
  /* …other props unchanged… */
/>
```

### 4b. `src/components/DashboardView.tsx`

**Types and props**

```ts
// Which panels the overview shows. "combined" = every layout's panels together.
// Colour is separate: `monoTone` draws any layout in the mono themes' grays.
type OverviewStyle = "glass" | "pearl" | "graphite" | "combined";

interface Props {
  overviewStyle?: OverviewStyle;
  monoTone?: boolean;
  // …existing props…
}
```

Destructure `monoTone` in `DashboardView({ overviewStyle, monoTone, … })` and pass it on:

```tsx
<DashboardOverview style={overviewStyle} monoTone={monoTone} /* …existing props… */ />
```

**Gray method wheel** — `GraphiteCharts`

```ts
const MONO_TONES = ["#e4e4e7", "#b9b9bf", "#94949b", "#76767d", "#cfcfd4", "#a6a6ad", "#86868d", "#68686f", "#5a5a60"];

function GraphiteCharts({ dates, activity, history, mono = false, combined = false }: {
  dates: Date[]; activity: number[]; history: HistoryEntry[]; mono?: boolean; combined?: boolean;
}) {
  // …
  const colors = mono ? MONO_TONES : ["#d9ed52", "#80cbad", "#74a7bd", "#d9a578", "#bd9dc4", "#98a174", "#e48e94", "#b3c1cb", "#a2a7a1"];
  // …
  // trend card title (avoids two "Recorded runs by day" cards in the combined layout):
  <h3 className="dash-card-title">{combined ? "Run trend" : "Recorded runs by day"}</h3>
```

**Panel selection** — top of `DashboardOverview`

```ts
function DashboardOverview({ style: requestedStyle, monoTone = false, /* …existing… */ }: {
  style: OverviewStyle;
  monoTone?: boolean;
  /* …existing… */
}) {
  const combined = requestedStyle === "combined";
  const style: Exclude<OverviewStyle, "combined"> = combined ? "graphite" : requestedStyle;
  const showRing = style === "glass" || combined;
  const showMostUsed = style === "glass" || combined;
  const showDaily = style === "pearl" || combined;
```

- Compute the "most used APIs" counts when `showMostUsed` (was `style === "glass"`).
- Show the outcome ring when `showRing` (was `style === "glass"`).
- Keep the segment bar as before (`style !== "glass"`).
- Section class:

```tsx
<section className={`dashboard-overview overview-${style}${combined ? " overview-combined" : ""}${monoTone ? " overview-mono" : ""}`}>
```

- Replace the single `overview-chart` card with two independent cards:

```tsx
{showMostUsed && <div className="dash-card overview-chart overview-most-used">
  {/* header "Most used APIs" + day <select>, api-usage-counters, api-usage-chart (unchanged markup) */}
</div>}
{showDaily && <div className="dash-card overview-chart overview-daily">
  <div className="overview-chart-header"><h3 className="dash-card-title">Recorded runs by day</h3></div>
  {/* overview-activity bars (unchanged markup) */}
</div>}
{style === "graphite" && <GraphiteCharts dates={dates} activity={activity} history={history} mono={monoTone} combined={combined} />}
```

Result per theme:

| Theme | Panels rendered |
|---|---|
| Graphite Mono | Request outcomes · Recorded runs by day (trend) · Request methods · summary cards |
| Slate | Request outcomes · Recorded runs by day (bars) · summary cards |
| Warm Stone | Request outcomes (ring) · Most used APIs · summary cards |
| Mono Ink | Request outcomes (ring) · Recorded runs by day · summary cards · Most used APIs · Request methods · Run trend |

## 5. Styles — append to `src/styles.css`

Paste this block at the **end** of the stylesheet (it must come after the base theme rules).

```css
/* ═════════ Mono themes: Graphite Mono, Slate, Mono Ink, Warm Stone ═════════
   Quiet monochrome glass over a static haze; HTTP methods become plain gray labels. */
html[data-theme="mono-graphite"] {
  --bg: #0b0b0c; --bg-1: #121214; --bg-2: #18181b; --bg-3: #232327; --bg-4: #2c2c31;
  --text: #f4f4f5; --text-dim: #c4c4c8; --text-mute: #8b8b93;
  --accent: #f4f4f5; --accent-ink: #0b0b0c;
  --mono-haze-1: rgba(72, 72, 82, 0.55); --mono-haze-2: rgba(52, 52, 58, 0.5);
}
html[data-theme="mono-slate"] {
  --bg: #0a0d12; --bg-1: #10141b; --bg-2: #141921; --bg-3: #1d2430; --bg-4: #263040;
  --text: #e8edf4; --text-dim: #b7c0cc; --text-mute: #7d8a9c;
  --accent: #8ea6c8; --accent-ink: #0a0d12;
  --mono-haze-1: rgba(43, 54, 69, 0.75); --mono-haze-2: rgba(31, 39, 51, 0.7);
}
html[data-theme="mono-ink"] {
  --bg: #000000; --bg-1: #080808; --bg-2: #0e0e0e; --bg-3: #1a1a1a; --bg-4: #242424;
  --text: #ffffff; --text-dim: #bdbdbd; --text-mute: #7a7a7a;
  --accent: #ffffff; --accent-ink: #000000;
  --mono-haze-1: rgba(38, 38, 38, 0.8); --mono-haze-2: rgba(26, 26, 26, 0.8);
}
html[data-theme="mono-stone"] {
  --bg: #0e0c0b; --bg-1: #161311; --bg-2: #1e1b19; --bg-3: #2a2623; --bg-4: #35302c;
  --text: #f3eee9; --text-dim: #c9c1b9; --text-mute: #8f857c;
  --accent: #d6b48f; --accent-ink: #1a1512;
  --mono-haze-1: rgba(59, 51, 45, 0.75); --mono-haze-2: rgba(42, 36, 32, 0.7);
}
html[data-theme^="mono-"] {
  color-scheme: dark;
  --accent-2: color-mix(in srgb, var(--accent) 82%, black);
  --accent-soft: color-mix(in srgb, var(--accent) 18%, transparent);
  --accent-gradient: linear-gradient(135deg, color-mix(in srgb, var(--accent) 80%, white), var(--accent) 55%, color-mix(in srgb, var(--accent) 78%, black));
  --border-focus: var(--accent);
  --bg-hover: color-mix(in srgb, var(--text) 6%, transparent);
  --bg-active: color-mix(in srgb, var(--text) 11%, transparent);
  --border: color-mix(in srgb, var(--text) 13%, transparent);
  --border-soft: color-mix(in srgb, var(--text) 8%, transparent);
  --ok: #a3b8a0; --warn: #cbbf9a; --err: #d08a8a; --info: #9aaac0;
  --mono-glass: color-mix(in srgb, var(--bg-2) 62%, transparent);
}

/* Static haze behind everything (no motion) */
html[data-theme^="mono-"] .app {
  background:
    radial-gradient(42% 50% at 6% 0%, var(--mono-haze-1), transparent 70%),
    radial-gradient(46% 56% at 100% 100%, var(--mono-haze-2), transparent 70%),
    var(--bg) !important;
}

/* Animatable custom properties for the edge light and drifting beam */
@property --mono-angle { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
@property --mono-ox { syntax: '<percentage>'; inherits: false; initial-value: 30%; }
@property --mono-oy { syntax: '<percentage>'; inherits: false; initial-value: 35%; }

/* Frosted glass panels */
html[data-theme^="mono-"] :is(.topbar, .sidebar, .app-footer, .right-sidebar-panel, .kpi-card, .dash-card, .dash-hero, .workspace) {
  background: var(--mono-glass) !important;
  border-color: var(--border-soft) !important;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text) 6%, transparent);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}
html[data-theme^="mono-"] .pane-body { background: color-mix(in srgb, var(--bg-2) 72%, transparent) !important; }

/* Dim light that slowly travels around the edge of the Studio workspace */
html[data-theme^="mono-"] .workspace { position: relative; }
html[data-theme^="mono-"] .workspace::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 3;
  padding: 1px;
  border-radius: inherit;
  pointer-events: none;
  background: conic-gradient(from var(--mono-angle),
    transparent 0 72%,
    color-mix(in srgb, var(--accent) 22%, transparent) 84%,
    color-mix(in srgb, var(--text) 30%, transparent) 88%,
    transparent 96%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  animation: pulse-mono-edge-spin 30s linear infinite;
}

/* Soft beam sweeping across the inside; its centre drifts slowly around (never pinned to the middle).
   Studio: over the workspace. Dashboard: a fixed layer behind the scrolling dashboard. */
html[data-theme^="mono-"] .workspace::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: inherit;
  pointer-events: none;
  background: conic-gradient(from var(--mono-angle) at var(--mono-ox) var(--mono-oy),
    transparent 0 70%,
    color-mix(in srgb, var(--text) 2%, transparent) 78%,
    color-mix(in srgb, var(--text) 7%, transparent) 88%,
    transparent 97%);
  mix-blend-mode: screen;
  animation: pulse-mono-edge-spin 30s linear infinite, pulse-mono-beam-drift 80s ease-in-out infinite;
}
html[data-theme^="mono-"] .dashboard-container {
  background: conic-gradient(from var(--mono-angle) at var(--mono-ox) var(--mono-oy),
    transparent 0 70%,
    color-mix(in srgb, var(--text) 2%, transparent) 78%,
    color-mix(in srgb, var(--text) 7%, transparent) 88%,
    transparent 97%) fixed no-repeat, transparent;
  animation: pulse-mono-edge-spin 30s linear infinite, pulse-mono-beam-drift 80s ease-in-out infinite;
}
@keyframes pulse-mono-edge-spin { to { --mono-angle: 360deg; } }
@keyframes pulse-mono-beam-drift {
  0%, 100% { --mono-ox: 30%; --mono-oy: 35%; }
  25% { --mono-ox: 68%; --mono-oy: 26%; }
  50% { --mono-ox: 74%; --mono-oy: 70%; }
  75% { --mono-ox: 34%; --mono-oy: 72%; }
}

/* Dashboard spacing (from Graphite Glass) */
html[data-theme^="mono-"] :is(.dash-hero, .dash-card) { padding: 12px; }
html[data-theme^="mono-"] .dash-title { color: var(--text); font-size: clamp(19px, 2.3vw, 30px); }
html[data-theme^="mono-"] .dash-content-grid { gap: 10px; }
html[data-theme^="mono-"] .dash-content-grid > * { min-width: 0; }
html[data-theme^="mono-"] :is(.collection-card, .env-var-row) { background: color-mix(in srgb, var(--text) 5%, transparent); border-color: var(--border-soft); }
html[data-theme^="mono-"] .collection-card:hover { background: var(--bg-hover); }

/* Graphite layout (Graphite Mono): outcomes beside compact summary cards, then trend + method wheel */
html[data-theme^="mono-"] .overview-graphite:not(.overview-combined) {
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 9px;
}
html[data-theme^="mono-"] .overview-graphite:not(.overview-combined) .overview-workspace {
  grid-column: 2;
  grid-row: 1;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
html[data-theme^="mono-"] .overview-graphite:not(.overview-combined) .overview-workspace .dash-card { padding: 8px; }

/* Combined layout (Mono Ink): every layout's panels, each in its own slot */
html[data-theme^="mono-"] .overview-combined {
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  grid-template-areas:
    "outcomes  daily"
    "workspace workspace"
    "mostused  methods"
    "trend     trend";
  gap: 9px;
}
html[data-theme^="mono-"] .overview-combined .overview-outcomes { grid-area: outcomes; }
html[data-theme^="mono-"] .overview-combined .overview-daily { grid-area: daily; }
html[data-theme^="mono-"] .overview-combined .overview-workspace { grid-area: workspace; gap: 9px; }
html[data-theme^="mono-"] .overview-combined .overview-most-used { grid-area: mostused; }
html[data-theme^="mono-"] .overview-combined .graphite-methods { grid-area: methods; }
html[data-theme^="mono-"] .overview-combined .graphite-trend { grid-area: trend; }
html[data-theme^="mono-"] .overview-combined .overview-workspace .dash-card { padding: 10px 12px; }

/* Mono colours for every layout's panels (ring, segments, bars, trend) */
html[data-theme^="mono-"] .overview-mono { --glass-chart-track: color-mix(in srgb, var(--text) 10%, transparent); }
html[data-theme^="mono-"] .overview-mono .overview-track { background: color-mix(in srgb, var(--text) 8%, transparent); }
html[data-theme^="mono-"] .overview-mono .overview-track > span { background: var(--text-dim); }
html[data-theme^="mono-"] .overview-mono .overview-ring { background: color-mix(in srgb, var(--text) 10%, transparent); }
html[data-theme^="mono-"] .overview-mono .overview-ring span { background: var(--bg-2); color: var(--text); }
html[data-theme^="mono-"] .overview-mono .overview-segments span:first-child { background: var(--text-dim); }
html[data-theme^="mono-"] .overview-mono .overview-segments span:last-child { background: var(--bg-4); }
html[data-theme^="mono-"] .overview-mono .graphite-trend svg { color: var(--text-dim); }

@media (max-width: 980px) {
  html[data-theme^="mono-"] .overview-combined {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "outcomes" "workspace" "daily" "mostused" "methods" "trend";
  }
  html[data-theme^="mono-"] .overview-graphite:not(.overview-combined) { grid-template-columns: minmax(0, 1fr); }
  html[data-theme^="mono-"] .overview-graphite:not(.overview-combined) .overview-workspace { grid-column: auto; grid-row: auto; }
}

/* Controls */
html[data-theme^="mono-"] .kv-mode-toggle-btn { background: var(--bg-3) !important; border-color: var(--border-soft) !important; color: var(--text-dim); }
html[data-theme^="mono-"] .modal { background: color-mix(in srgb, var(--bg-2) 92%, transparent) !important; border-color: var(--border) !important; }
html[data-theme^="mono-"] :is(input, select, textarea) { background-color: color-mix(in srgb, var(--bg) 55%, transparent); border-color: var(--border-soft); color: var(--text); }
html[data-theme^="mono-"] select option { background: var(--bg-2); color: var(--text); }
html[data-theme^="mono-"] :is(input, select, textarea):focus-visible { border-color: var(--border); box-shadow: 0 0 0 3px color-mix(in srgb, var(--text) 8%, transparent); outline: none; }

/* HTTP methods: plain gray labels */
html[data-theme^="mono-"] :is(.method-get, .method-post, .method-put, .method-patch, .method-delete, .method-head, .method-options, .method-ws) {
  color: var(--text-dim); background: color-mix(in srgb, var(--text) 6%, transparent); border-color: var(--border-soft);
}

/* Primary buttons: accent fill with dark ink and a slow sheen */
html[data-theme^="mono-"] :is(.btn-primary, .primary, .send-btn) {
  color: var(--accent-ink);
  background: linear-gradient(100deg, transparent 35%, rgba(255, 255, 255, 0.35) 50%, transparent 65%) var(--accent) !important;
  background-size: 260% 100% !important;
  animation: pulse-mono-sheen 4s ease-in-out infinite;
}
@keyframes pulse-mono-sheen { 0%, 55% { background-position: 130% 0; } 100% { background-position: -30% 0; } }
html[data-theme^="mono-"] ::selection { background: color-mix(in srgb, var(--accent) 30%, transparent); }

@media (prefers-reduced-motion: reduce) {
  html[data-theme^="mono-"] :is(.btn-primary, .primary, .send-btn) { animation: none; }
  html[data-theme^="mono-"] .workspace::after { animation: none; opacity: .5; }
  html[data-theme^="mono-"] .workspace::before { display: none; }
  html[data-theme^="mono-"] .dashboard-container { animation: none; background: transparent; }
}
```

Differences from the Aether Studio copy, needed because there is no IDE in the standalone app:

- Selectors use `data-theme` instead of `data-ide-theme`.
- Each theme sets `--accent` and `--accent-ink` itself (in Aether Studio the IDE sends them).
- `--accent-2`, `--accent-soft`, `--accent-gradient` and `--border-focus` are derived from `--accent`.
- Primary buttons set `color: var(--accent-ink)`. Without it, text on the white accent buttons of
  Graphite Mono and Mono Ink would be white on white.

## 6. Optional: retire the old themes

Aether Studio removed Graphite Glass, Midnight Blue, Deep Charcoal, Pearl Glass and Frenky Orange in
favour of these four. To do the same in standalone Pulse:

1. Remove `graphite`, `blue`, `dark` and `pearl` from `THEME_PRESETS` (keep the CSS; the mono
   Dashboard layouts reuse the `overview-graphite` and `overview-pearl` classes).
2. Migrate saved choices where the theme is read from `localStorage` (`pulse_theme`):

```ts
const RETIRED: Record<string, ThemeMode> = {
  graphite: "mono-graphite",
  blue: "mono-slate",
  dark: "mono-ink",
  pearl: "light",
};
const saved = localStorage.getItem("pulse_theme") ?? "";
const initial = (RETIRED[saved] ?? saved) as ThemeMode;
```

3. Pick a new default (Aether Studio uses `mono-graphite`).

## 7. Check it

1. `npm run build` (runs `tsc -b`, so type errors in the new props show up here).
2. Open Settings → pick each mono theme in turn:
   - Studio: glass panels, gray method labels, a faint line of light circling the workspace edge
     (30 s per turn) and a soft beam drifting across it.
   - Dashboard: the panels listed in the table in section 4, in gray, with the beam drifting behind.
3. Turn on "reduce motion" in the OS and reload: nothing moves, and the beam is gone.

Browser support: the edge light and drifting beam need `@property`, which Chromium, Safari 16.4+ and
Firefox 128+ support. In older browsers the panels render normally, just without that motion.
