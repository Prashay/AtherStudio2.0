# Aether IDE + Agent — Mono themes (replication guide)

This guide adds the four **mono themes** to the Aether **IDE** and **Agent** views only
(no Studio or Dashboard; that half lives in `pulse/MONO_THEMES.md`).

| Theme id | Name | Feel | Accent |
|---|---|---|---|
| `mono-graphite` | Graphite Mono | Pure neutral grays | White `#f4f4f5` |
| `mono-slate` | Slate | Cool blue‑gray | Steel blue `#8ea6c8` |
| `mono-ink` | Mono Ink | True black and white | White `#ffffff` |
| `mono-stone` | Warm Stone | Warm taupe grays | Sand `#d6b48f` |

Shared look and motion:

- **Frosted glass panels** (file tree, editor, chat, tool windows) over a **static** two‑spot haze.
  No wallpaper image and no background motion.
- **IDE view**: a dim line of light circles the **editor** edge (one turn every **30 s**), and a soft
  beam sweeps faintly across the editor. The beam's centre **drifts** around the panel (one loop
  every **80 s**), so it is never pinned to the middle.
- **Agent view**: the same drifting beam over the **chat** panel, offset in time so it never sweeps in
  step with the editor.
- **Slow sheen** across primary buttons (every 4 s), a gentle lift on hover.
- **Muted colour**: code highlighting uses shades of the theme's own gray (comments dim and italic),
  the terminal uses softened ANSI colours, the view switcher is a quiet pill.
- No cursor‑following light (it was removed on purpose).
- With `prefers-reduced-motion: reduce`, all motion stops and the beam is hidden.

The theme is applied as `data-workbench-theme="<id>"` on `<html>`.

---

## 0. Prerequisites (already in Aether Studio)

The mono rules build on the generic workbench‑theme plumbing in `src/dark-workbench.css`. If you
replicate into a copy of this codebase, it is already there. Check that these exist:

- `[data-workbench-theme]:not([data-workbench-theme="frenky-orange"]) .app.intellij-workbench { … }`
  maps `--theme-text / --theme-muted / --theme-bg / --theme-side / --theme-card` onto
  `--paper / --muted / --ink / --panel / --panel-2 / --line`.
- `… .app.intellij-workbench::before { position: fixed; inset: 0; z-index: -1; … }` is the
  wallpaper layer, and `@keyframes workbench-wallpaper-enter` fades it in.
- `--ui-accent: var(--custom-accent, var(--theme-accent, #ff7624));` (and `--ui-accent-ink`), so the
  per‑theme `--theme-accent` drives every accent.

## 1. Settings: theme list, default and migration — `src/SettingsModal.jsx`

**Default theme**

```js
export const DEFAULT_SETTINGS = {
  // …
  workbenchTheme: 'mono-graphite',
  // …
}
```

**Allowed themes and migration of retired ones** (place above `loadSettings`)

```js
export const WORKBENCH_THEMES = ['light', 'glass', 'liquid', 'mono-graphite', 'mono-slate', 'mono-ink', 'mono-stone']

// Retired themes move to their closest current one.
const RETIRED_THEMES = {
  'frenky-orange': 'mono-stone',
  graphite: 'mono-graphite',
  blue: 'mono-slate',
  dark: 'mono-ink',
  pearl: 'light'
}

export function normalizeWorkbenchTheme(id) {
  if (WORKBENCH_THEMES.includes(id)) return id
  return RETIRED_THEMES[id] || DEFAULT_SETTINGS.workbenchTheme
}
```

**In `loadSettings()`**, after merging saved settings:

```js
loaded.workbenchTheme = normalizeWorkbenchTheme(saved.workbenchTheme)
if (!saved.themeAccentCustomized) {
  loaded.theme = 'theme-default'
}
```

**Theme picker** (General & Theme → Theme). The chip list becomes:

```jsx
<label>Theme</label>
<p className="field-desc">One theme for every panel: IDE and Agent.</p>
<div className="theme-grid">
  {[
    ['light', 'Apple Light', '#f5f5f7'],
    ['glass', 'Frosted Glass', '#342d29'],
    ['liquid', 'Liquid Glass', 'linear-gradient(135deg, #3a3a3c, #1c1c1e 60%, #0a84ff)'],
    ['mono-graphite', 'Graphite Mono', 'linear-gradient(135deg, #3a3a40, #0b0b0c 70%)'],
    ['mono-slate', 'Slate', 'linear-gradient(135deg, #2b3645, #0a0d12 65%, #8ea6c8)'],
    ['mono-ink', 'Mono Ink', 'linear-gradient(135deg, #2a2a2a, #000 70%)'],
    ['mono-stone', 'Warm Stone', 'linear-gradient(135deg, #3b332d, #0e0c0b 65%, #d6b48f)']
  ].map(([id, label, color]) => { /* existing theme-chip button */ })}
</div>
```

Rename the accent section to **Accent Color** ("Applies to every panel; the theme keeps its
wallpaper and surface effects.").

## 2. Apply the theme — `src/App.jsx`

```js
import { /* … */ normalizeWorkbenchTheme } from './SettingsModal.jsx'

useEffect(() => {
  if (settings.theme) document.documentElement.setAttribute('data-theme', settings.theme)
  document.documentElement.setAttribute('data-workbench-theme', normalizeWorkbenchTheme(settings.workbenchTheme))
}, [settings.theme, settings.workbenchTheme])
```

No JavaScript is needed for the effects; they are pure CSS. (Do **not** add a pointer‑tracking
spotlight; it was tried and removed.)

## 3. Terminal colours — `src/TerminalPanel.jsx`

At the top of `terminalTheme()`, before the light/dark branches:

```js
const mono = /^mono-/.test(document.documentElement.dataset.workbenchTheme || '')
if (mono) {
  const fg = cssVar('--theme-text', '#f4f4f5')
  return {
    background: '#00000000', foreground: fg, cursor: fg, cursorAccent: '#000000', selectionBackground: '#ffffff26',
    black: '#2a2a2e', red: '#d08a8a', green: '#a3b8a0', yellow: '#cbbf9a', blue: '#9aaac0', magenta: '#b5a3bd', cyan: '#9fb8b8', white: '#c8c8cc',
    brightBlack: '#6b6b72', brightRed: '#e0a3a3', brightGreen: '#bccdb9', brightYellow: '#dcd2b2', brightBlue: '#b3c1d4', brightMagenta: '#c9bacf', brightCyan: '#b7cccc', brightWhite: '#f4f4f5'
  }
}
```

The terminal already re‑themes when `data-workbench-theme` changes (a `MutationObserver` on `<html>`).

## 4. Styles — append to `src/dark-workbench.css`

Paste at the **end** of the file (after the generic workbench‑theme rules, so these win).

```css
/* ═════════ Mono themes — quiet monochrome glass: Graphite Mono, Slate, Mono Ink, Warm Stone ═════════
   Static soft haze (no wallpaper image, no background motion), frosted panels, a dim rotating edge
   light and drifting beam, a soft sheen on primary buttons and muted syntax colours. */
[data-workbench-theme="mono-graphite"] {
  --theme-bg: #0b0b0c; --theme-side: #18181b; --theme-card: #232327; --theme-text: #f4f4f5; --theme-muted: #8b8b93;
  --theme-accent: #f4f4f5; --theme-accent-ink: #0b0b0c;
  --mono-haze-1: rgba(72, 72, 82, 0.55); --mono-haze-2: rgba(52, 52, 58, 0.5);
  --syn-kw: #e4e4e7; --syn-type: #d4d4d8; --syn-fn: #f4f4f5; --syn-str: #a1a1aa; --syn-com: #63636b; --syn-lit: #c4c4cc; --syn-prop: #b4b4bc;
}
[data-workbench-theme="mono-slate"] {
  --theme-bg: #0a0d12; --theme-side: #141921; --theme-card: #1d2430; --theme-text: #e8edf4; --theme-muted: #7d8a9c;
  --theme-accent: #8ea6c8; --theme-accent-ink: #0a0d12;
  --mono-haze-1: rgba(43, 54, 69, 0.75); --mono-haze-2: rgba(31, 39, 51, 0.7);
  --syn-kw: #a9bbd6; --syn-type: #c3cfdf; --syn-fn: #e1e7f0; --syn-str: #93a4ba; --syn-com: #5d6a7c; --syn-lit: #b8c6d9; --syn-prop: #9fb0c6;
}
[data-workbench-theme="mono-ink"] {
  --theme-bg: #000000; --theme-side: #0e0e0e; --theme-card: #1a1a1a; --theme-text: #ffffff; --theme-muted: #7a7a7a;
  --theme-accent: #ffffff; --theme-accent-ink: #000000;
  --mono-haze-1: rgba(38, 38, 38, 0.8); --mono-haze-2: rgba(26, 26, 26, 0.8);
  --syn-kw: #ffffff; --syn-type: #e0e0e0; --syn-fn: #f0f0f0; --syn-str: #9e9e9e; --syn-com: #5c5c5c; --syn-lit: #cfcfcf; --syn-prop: #b5b5b5;
}
[data-workbench-theme="mono-stone"] {
  --theme-bg: #0e0c0b; --theme-side: #1e1b19; --theme-card: #2a2623; --theme-text: #f3eee9; --theme-muted: #8f857c;
  --theme-accent: #d6b48f; --theme-accent-ink: #1a1512;
  --mono-haze-1: rgba(59, 51, 45, 0.75); --mono-haze-2: rgba(42, 36, 32, 0.7);
  --syn-kw: #dcc6ad; --syn-type: #e6d8c8; --syn-fn: #f0e9e2; --syn-str: #b4a898; --syn-com: #6f665e; --syn-lit: #cbb89f; --syn-prop: #bfb2a3;
}
[data-workbench-theme^="mono-"] {
  --theme-tint: transparent;
  --theme-opacity: 55%;
  --theme-wallpaper:
    radial-gradient(42% 50% at 6% 0%, var(--mono-haze-1), transparent 70%),
    radial-gradient(46% 56% at 100% 100%, var(--mono-haze-2), transparent 70%);
  --mono-glass: color-mix(in srgb, var(--theme-side) 62%, transparent);
  --mono-edge: color-mix(in srgb, var(--theme-text) 9%, transparent);
  --mono-edge-strong: color-mix(in srgb, var(--theme-text) 22%, transparent);
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench.app { background: var(--theme-bg); --line: color-mix(in srgb, var(--theme-text) 12%, transparent); }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench::before {
  background: var(--theme-wallpaper);
  animation: workbench-wallpaper-enter 400ms ease-out both; /* static: no drift */
}

/* Frosted panels */
@property --mono-angle { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.side, .chat, .stage, .maven-tool-window, .maven-panel, .structure-tool) {
  background: var(--mono-glass) !important;
  border-color: var(--mono-edge) !important;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--theme-text) 6%, transparent);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .topbar {
  background: color-mix(in srgb, var(--theme-bg) 55%, transparent) !important;
  border-bottom: 1px solid var(--mono-edge);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.code-editor, .code-gutter) { background: color-mix(in srgb, var(--theme-bg) 70%, transparent) !important; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.side-head, .stage-head, .chat-head, .editor-bar, .vcs-bottom-header, .maven-tool-window > header) {
  background: transparent !important; border-color: var(--mono-edge) !important;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .terminal-body.xterm-body { background: color-mix(in srgb, var(--theme-bg) 60%, transparent); }

/* IDE view: dim light that slowly travels around the editor's edge */
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .stage { position: relative; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .stage::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 3;
  padding: 1px;
  border-radius: inherit;
  pointer-events: none;
  background: conic-gradient(from var(--mono-angle),
    transparent 0 72%,
    color-mix(in srgb, var(--ui-accent) 22%, transparent) 84%,
    color-mix(in srgb, var(--theme-text) 30%, transparent) 88%,
    transparent 96%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  animation: mono-edge-spin 30s linear infinite;
}
/* IDE view (editor .stage) and Agent view (chat .chat): a soft beam sweeping faintly across the panel.
   Its centre drifts slowly around the panel (never pinned to the middle). */
@property --mono-ox { syntax: '<percentage>'; inherits: false; initial-value: 30%; }
@property --mono-oy { syntax: '<percentage>'; inherits: false; initial-value: 35%; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .chat { position: relative; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.stage, .chat)::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: inherit;
  pointer-events: none;
  background: conic-gradient(from var(--mono-angle) at var(--mono-ox) var(--mono-oy),
    transparent 0 70%,
    color-mix(in srgb, var(--theme-text) 2%, transparent) 78%,
    color-mix(in srgb, var(--theme-text) 7%, transparent) 88%,
    transparent 97%);
  mix-blend-mode: screen;
  animation: mono-edge-spin 30s linear infinite, mono-beam-drift 80s ease-in-out infinite;
}
/* Offset the chat's beam so two panels never sweep in sync */
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .chat::before { animation-delay: -13s, -40s; }
@keyframes mono-edge-spin { to { --mono-angle: 360deg; } }
@keyframes mono-beam-drift {
  0%, 100% { --mono-ox: 30%; --mono-oy: 35%; }
  25% { --mono-ox: 68%; --mono-oy: 26%; }
  50% { --mono-ox: 74%; --mono-oy: 70%; }
  75% { --mono-ox: 34%; --mono-oy: 72%; }
}

/* View switcher pill (IDE / Agent) */
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .modes {
  background: color-mix(in srgb, var(--theme-text) 4%, transparent); border: 1px solid var(--mono-edge); border-radius: 999px; padding: 2px;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .modes button { border-radius: 999px; color: var(--muted); background: transparent; border: 0; transition: color .2s, background .2s; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .modes button.on {
  color: var(--theme-text); background: color-mix(in srgb, var(--theme-text) 11%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--theme-text) 14%, transparent);
}

/* Controls */
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.ghost, .model-btn, .workbench-menu-toggle, .launch-selector select, .project-switcher > summary) {
  background: color-mix(in srgb, var(--theme-text) 4%, transparent); border: 1px solid var(--mono-edge); color: var(--paper);
  transition: background .18s, border-color .18s;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.ghost, .model-btn, .workbench-menu-toggle):hover {
  background: color-mix(in srgb, var(--theme-text) 9%, transparent); border-color: var(--mono-edge-strong);
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .primary {
  color: var(--ui-accent-ink); border: 1px solid transparent;
  background: linear-gradient(100deg, transparent 35%, rgba(255, 255, 255, 0.35) 50%, transparent 65%) var(--ui-accent);
  background-size: 260% 100%;
  animation: mono-sheen 4s ease-in-out infinite;
  transition: transform .15s, box-shadow .2s;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .primary:hover:not(:disabled) {
  transform: translateY(-1px); box-shadow: 0 0 16px color-mix(in srgb, var(--ui-accent) 30%, transparent);
}
@keyframes mono-sheen { 0%, 55% { background-position: 130% 0; } 100% { background-position: -30% 0; } }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(input, textarea, select):focus-visible {
  border-color: var(--mono-edge-strong); box-shadow: 0 0 0 3px color-mix(in srgb, var(--theme-text) 8%, transparent); outline: none;
}

/* Tree and tabs */
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .tree-item { transition: background .18s, transform .18s; }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .tree-item:hover:not(.on) { background: color-mix(in srgb, var(--theme-text) 6%, transparent); transform: translateX(2px); }
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .tree-item.on {
  background: color-mix(in srgb, var(--theme-text) 9%, transparent) !important; border-color: transparent !important;
  box-shadow: inset 2px 0 0 var(--ui-accent) !important;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .tab.editor-tab.on {
  background: color-mix(in srgb, var(--theme-text) 7%, transparent) !important; border-color: transparent !important;
  box-shadow: inset 0 -2px 0 var(--ui-accent) !important;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench .workbench-strip button[aria-pressed="true"] {
  color: var(--theme-text) !important; background: color-mix(in srgb, var(--theme-text) 11%, transparent) !important;
}
:root[data-workbench-theme^="mono-"] .app.intellij-workbench ::selection { background: color-mix(in srgb, var(--ui-accent) 30%, transparent); }

/* Muted syntax colours */
:root[data-workbench-theme^="mono-"] :is(.java-keyword, .java-css-selector, .java-md-heading, .java-md-list) { color: var(--syn-kw); }
:root[data-workbench-theme^="mono-"] :is(.java-type, .java-annotation, .java-xml-tag) { color: var(--syn-type); }
:root[data-workbench-theme^="mono-"] :is(.java-method, .java-builtin, .java-md-link, .java-md-bold) { color: var(--syn-fn); }
:root[data-workbench-theme^="mono-"] :is(.java-string, .java-xml-value, .java-css-value, .java-json-string, .java-yaml-string) { color: var(--syn-str); }
:root[data-workbench-theme^="mono-"] :is(.java-comment, .java-doc) { color: var(--syn-com); font-style: italic; }
:root[data-workbench-theme^="mono-"] :is(.java-literal, .java-json-number, .java-md-code, .java-md-fence) { color: var(--syn-lit); }
:root[data-workbench-theme^="mono-"] :is(.java-import, .java-property, .java-variable, .java-json-key, .java-self, .java-xml-attr) { color: var(--syn-prop); }
:root[data-workbench-theme^="mono-"] :is(.java-xml-punct, .java-yaml-punct) { color: var(--theme-muted); }

@media (prefers-reduced-motion: reduce) {
  :root[data-workbench-theme^="mono-"] .app.intellij-workbench .primary { animation: none; }
  :root[data-workbench-theme^="mono-"] .app.intellij-workbench .stage::after { animation: none; opacity: .5; }
  :root[data-workbench-theme^="mono-"] .app.intellij-workbench :is(.stage, .chat)::before { display: none; }
  :root[data-workbench-theme^="mono-"] .app.intellij-workbench .tree-item:hover:not(.on) { transform: none; }
}
```

## 5. Optional: IDE / Agent view toggles

Aether Studio also has **Settings → General & Theme → Workspace Views**, where each view can be
switched off (hidden from the top bar). For an IDE + Agent‑only app, keep just two entries:

```js
export const DEFAULT_SETTINGS = { /* … */ enabledViews: { ide: true, agent: true } }

export const WORKSPACE_VIEWS = [
  ['ide', 'IDE', 'Code editor, project tree, run & debug'],
  ['agent', 'Agent', 'Workspace AI agent']
]

// Always keep at least one view enabled.
export function normalizeEnabledViews(value) {
  const out = { ...DEFAULT_SETTINGS.enabledViews }
  if (value && typeof value === 'object') {
    for (const [id] of WORKSPACE_VIEWS) if (typeof value[id] === 'boolean') out[id] = value[id]
  }
  if (!WORKSPACE_VIEWS.some(([id]) => out[id])) out.ide = true
  return out
}
```

In `App.jsx`, render the IDE / Agent buttons only when enabled, and switch to the other view if the
current one is turned off:

```jsx
const enabledViews = normalizeEnabledViews(settings.enabledViews)

useEffect(() => {
  const current = mode === 'agent' ? 'agent' : 'ide'
  if (enabledViews[current]) return
  switchMode(current === 'ide' ? 'agent' : 'editor')
}, [enabledViews.ide, enabledViews.agent, mode])

{enabledViews.ide && <button /* IDE */ />}
{enabledViews.agent && <button /* Agent */ />}
```

## 6. Check it

1. `npm --prefix frontend run build`.
2. Settings → General & Theme → pick each mono theme and save:
   - **IDE**: frosted panels, muted code colours, a faint line of light circling the editor
     (30 s per turn) and a soft beam drifting across it; the Run button has a slow sheen.
   - **Agent**: the same beam drifting over the chat panel, out of step with the editor.
   - **Terminal**: softened colours.
3. A saved retired theme (for example `frenky-orange`) opens as its replacement (`mono-stone`).
4. Turn on "reduce motion" in the OS and reload: nothing moves, and the beam is gone.

Browser support: the edge light and drifting beam need `@property` (Chromium and Electron, Safari
16.4+, Firefox 128+). In older browsers the panels render normally, just without that motion.
