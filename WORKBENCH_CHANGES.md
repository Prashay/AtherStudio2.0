# Aether Studio — workbench changes

This document covers the recent non‑visual changes to Aether Studio:

1. [Workspace views](#1-workspace-views-show-or-hide-ide-agent-studio-dashboard): show or hide IDE / Agent / Studio / Dashboard, and only run what is shown.
2. [One settings place for theme and colours](#2-one-settings-place-for-theme-and-colours).
3. [Manual Java compiler check and editor corner buttons](#3-manual-java-compiler-check-and-editor-corner-buttons).
4. [Keymap: keyboard shortcut manager](#4-keymap-keyboard-shortcut-manager), with IntelliJ and Eclipse presets and the new line actions.

The mono theme design (Graphite Mono, Slate, Mono Ink, Warm Stone and their effects) is documented
separately in `frontend/MONO_THEMES.md` (IDE + Agent) and `pulse/MONO_THEMES.md` (Studio + Dashboard).

---

## 1. Workspace views: show or hide IDE, Agent, Studio, Dashboard

**Where:** Settings → General & Theme → **Workspace Views**.

Each view has a checkbox. Only checked views appear in the top‑bar switcher, and only those run.

| Behaviour | Detail |
|---|---|
| At least one view stays on | The last checked box is disabled, with the tooltip "At least one view must stay enabled". |
| Current view turned off | The app switches to the first enabled view, in the order IDE → Agent → Studio → Dashboard. |
| Studio and Dashboard both off | Pulse (the API studio and its local API server on port 3001) is **stopped**: the view is removed and the server process killed. |
| Studio or Dashboard turned on | Pulse starts on demand (it no longer starts with the app). |
| IDE and Agent both off | Clicking the top bar no longer drops you out of Studio/Dashboard into a hidden view. |
| Settings tab "Studio & Dashboard" | Shown only while Studio or Dashboard is enabled. |
| Saving | Applies when you click **Save Preferences**. Stored in `aether.settings.v1` → `enabledViews`. |

IDE and Agent are two layouts of the same window, so turning one off only hides its button.

### Implementation

| File | Change |
|---|---|
| `frontend/src/SettingsModal.jsx` | `DEFAULT_SETTINGS.enabledViews = { ide, agent, studio, dashboard }`, `WORKSPACE_VIEWS`, `normalizeEnabledViews()` (always keeps one on), the checkbox list in General & Theme. |
| `frontend/src/App.jsx` | Renders only enabled view buttons; an effect switches away from a disabled view; calls `pulseBridge.setEnabled(studio \|\| dashboard)`; the web build renders the Pulse iframe only when enabled. |
| `electron/preload.cjs` | `electronAPI.pulse.setEnabled(on)` → IPC `ather:pulse-enable`. |
| `electron/pulse-view.cjs` | `attach()` only remembers the window. `start()` creates the Pulse view and forks the mock server; `stop()` removes the view and kills the server. The last top offset and theme are remembered so a late start still lines up and matches the IDE. |

---

## 2. One settings place for theme and colours

Theme and accent colour are set **once**, in Settings → General & Theme, and apply to every panel:
IDE, Agent, Studio and Dashboard.

- **Theme** (was "Workbench Theme"): "One theme for every panel: IDE, Agent, Studio and Dashboard."
- **Accent Color** (was "Color Accent & Aura Theme"): applies to every panel.
- Removed from **Settings → Studio & Dashboard**: the "Match IDE theme" switch and the separate "Studio
  Theme" picker. A note links back to General & Theme. Studio fonts, response layout and request timeout stay there.
- Removed from Studio's own top bar (when running inside the app): the quick theme‑cycle button.
- Inside the app, Studio always follows the IDE theme, even if matching was turned off before
  (`pulse/src/App.tsx`: `followIde` is forced on when embedded; theme / followIde patches are ignored).
- The Dashboard layout now follows the IDE theme too, instead of a theme Studio had saved separately.
- Retired themes are migrated on load (`normalizeWorkbenchTheme()`): Frenky Orange → Warm Stone,
  Graphite Glass → Graphite Mono, Midnight Blue → Slate, Deep Charcoal → Mono Ink, Pearl Glass → Apple Light.
  New installs default to Graphite Mono.

Standalone Pulse (outside the app) keeps its own theme picker.

---

## 3. Manual Java compiler check and editor corner buttons

The Java compiler check no longer runs automatically. It used to run 0.7 s after every keystroke.

| When | What happens |
|---|---|
| A Java file opens or is created | Nothing is checked. Status shows **•** "Not checked yet". No error lines, underlines, gutter marks, red tab or red file‑tree entry. |
| You click the **hammer** (or press the *Run compiler check* shortcut) | The check runs (spinner on the hammer), then marks appear for what it finds. |
| You edit after a check | Marks clear (their line numbers may no longer match). Status shows "Not checked since your last edit"; the hammer gets an accent outline. |

Non‑Java files (JSON, YAML, XML, …) still validate as you type: that check is fast and local.

**Editor top‑right corner**, left to right:

| Button | Action |
|---|---|
| `</>` Format | Formats Java, JSON or YAML. Spinner while running, then a short note ("Java formatted") that fades after ~2.5 s. Replaces the old "Format Java" text bar. |
| Hammer | Runs the Java compiler check (Java files only). |
| Status badge | ✓ / ✕ / count / • ; click for the list of problems. |

The bar above the code now appears only for "Matching brace on line …".

**Files:** `frontend/src/CodeEditor.jsx` (`javaCheckRequest`, `javaChecking`, `javaStale`, the
`editor-corner-actions` toolbar), `frontend/src/styles.css` (`.editor-corner-*`, `.is-stale`).

---

## 4. Keymap: keyboard shortcut manager

**Where:** Settings → **Keymap**.

- Pick a preset: **IntelliJ IDEA** (default) or **Eclipse**.
- Search actions or shortcuts.
- **+** on an action, then press keys to add a shortcut. Escape cancels; pressing Shift twice records "Double Shift".
- **×** removes a shortcut; **↺** resets one action to the preset; **Reset all** clears every change.
- Changed actions are tagged **Custom**. A shortcut used by another action is outlined in amber, with a note naming it.
- Switching presets asks first, then clears custom shortcuts (they belong to the preset they were made on).
- Applies on **Save Preferences**. Stored in `aether.settings.v1` → `keymap: { preset, overrides }`;
  `overrides` maps an action id to its full list of shortcuts.

### Default shortcuts

| Action | IntelliJ IDEA | Eclipse |
|---|---|---|
| Duplicate line or selection **(new)** | Ctrl+D | Ctrl+Alt+Down |
| Delete line **(new)** | Ctrl+Y | Ctrl+D |
| Move line up **(new)** | Alt+Shift+Up | Alt+Up |
| Move line down **(new)** | Alt+Shift+Down | Alt+Down |
| Format code | Ctrl+Alt+L | Ctrl+Shift+F |
| Find in file | Ctrl+F | Ctrl+F |
| Run compiler check (Java) **(new)** | Ctrl+F9 | Ctrl+B |
| Go to declaration or usages | Ctrl+B, F4, F12, Ctrl+Enter | F3, F12 |
| Show quick fixes | Alt+Enter | Ctrl+1 |
| Toggle breakpoint | Ctrl+F8 | Ctrl+Shift+B |
| Search everywhere (files) | Double Shift, Ctrl+Shift+F, Ctrl+P | Ctrl+Shift+R, Ctrl+H |
| Save file | Ctrl+S | Ctrl+S |
| Close editor tab | Ctrl+F4 | Ctrl+W, Ctrl+F4 |
| Open or import files | Ctrl+O | Ctrl+O |
| Show or hide file tree | Alt+1 | Alt+1 |
| Show or hide AI chat | Ctrl+J | Ctrl+J |
| Show or hide terminal | Alt+F12, Ctrl+` | Ctrl+Alt+T, Ctrl+` |
| Open settings | Ctrl+Alt+S, Ctrl+, | Ctrl+, |
| Run application **(new)** | Shift+F10 | Ctrl+F11 |
| Debug application **(new)** | Shift+F9 | F11 |
| Stop application | Ctrl+F2 | Ctrl+F2 |
| Show or hide run panel | Alt+4 | Alt+4 |
| Show or hide debug panel | Alt+5 | Alt+5 |
| Commit changes | Ctrl+K | Ctrl+Alt+C |
| Open Git panel | Ctrl+Shift+K | Ctrl+Shift+K |
| Show or hide Git log | Alt+9 | Alt+9 |
| Update project (Git pull) | Ctrl+T | — |

### Line actions

- Duplicate copies the current line below (or, with a selection, inserts a copy of the selection after it and selects the copy).
- Delete removes every line the selection touches.
- Move swaps the selected lines with the line above or below and keeps the selection.
- All three edit through the browser's own editing command, so **Ctrl+Z undoes them**.
- If part of the file is folded, the first press unfolds it; press again to run the action.

### Behaviour changes

- **File tree toggle is now Alt+1** (IntelliJ). Before, Ctrl+B both jumped to the declaration in the
  editor *and* toggled the tree. Add Ctrl+B back for the tree in the Keymap tab if you prefer.
- **Ctrl+Up / Ctrl+Down** no longer jump to a declaration (that was a side effect, not an IntelliJ shortcut).
- **Tooltips and right‑click menus** show your current shortcuts, so they update when you change them.
- The **"Push…"** menu entry no longer shows Ctrl+Shift+K (that key opens the Git panel).
- **Desktop menu:** Save, Find in File and Search Everywhere still *show* their keys in the app menu, but
  no longer *capture* them (`registerAccelerator: false`). The keymap handles them, so Eclipse's
  Ctrl+Shift+F formats instead of opening search.

### Implementation

| File | Change |
|---|---|
| `frontend/src/keymap.js` **(new)** | `KEYMAP_ACTIONS` (id, label, group, scope `editor`/`global`), IntelliJ and Eclipse preset bindings, `normalizeKeymap`, `resolveKeymap`, `eventToBinding`, `actionForEvent`, `bindingConflicts`, `createDoubleShiftDetector`. |
| `frontend/src/KeymapSettings.jsx` **(new)** | The Keymap settings tab (presets, search, record/remove/reset, conflict notes). |
| `frontend/src/SettingsModal.jsx` | `keymap` in `DEFAULT_SETTINGS`, normalized in `loadSettings()`, new **Keymap** nav tab. |
| `frontend/src/CodeEditor.jsx` | New `keymap` prop. `runEditorAction()` handles editor actions (line actions, format, find, compile check, go to declaration, quick fix, breakpoint) and stops the event so app shortcuts do not also fire. The hard‑coded key checks were removed. |
| `frontend/src/App.jsx` | One keymap‑driven `keydown` handler with `runGlobalAction()` and double‑Shift detection replaces three hard‑coded handlers. It ignores keys the editor already handled. `kb(id)` / `kbHint(id)` render current shortcuts in tooltips and menus. |
| `frontend/src/dark-workbench.css` | `.keymap-*` styles. |
| `electron/main.cjs` | `registerAccelerator: false` on Save, Find in File, Search Everywhere. |

Adding an action: add it to `KEYMAP_ACTIONS` and both preset tables in `keymap.js`, then handle its id
in `runEditorAction()` (editor scope) or `runGlobalAction()` (global scope).

---

## Checking it

1. `npm run build` (or restart with `npm start`), then open the app.
2. **Workspace views:** uncheck Studio and Dashboard and save. Their buttons disappear and nothing listens on port 3001. Re‑check one and Pulse starts.
3. **Settings:** General & Theme is the only place with a theme picker. Studio & Dashboard has no theme controls.
4. **Compiler check:** open or create a Java file; no marks appear. Click the hammer; marks appear. Edit; they clear.
5. **Keymap:** in a Java file press Ctrl+D, Ctrl+Y and Alt+Shift+Up (IntelliJ), then Ctrl+Z three times; the file is unchanged. Tap Shift twice; Search Everywhere opens. Switch to Eclipse and save; Ctrl+Shift+F formats.

## Known limits

- Verified in a browser preview of the built app, not yet in the packaged desktop app.
- In the desktop app, **Ctrl+O** still opens the native *Open Project / Folder* menu item (its accelerator is still registered), so the keymap's *Open or import files* action only applies in the web build.
- Shortcuts that the OS or Electron reserve (for example Alt+F4) cannot be overridden.
