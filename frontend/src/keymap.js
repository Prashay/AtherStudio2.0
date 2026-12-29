// Keyboard shortcut manager: action registry, IntelliJ / Eclipse presets, user overrides.
//
// A binding is a string such as "Ctrl+D", "Ctrl+Alt+Down", "Shift+F10" or a special
// double-tap ("Shift Shift", "Alt Alt"). Modifiers are always written in the order Ctrl, Alt, Shift, Meta.

export const KEYMAP_PRESETS = [
  ['intellij', 'IntelliJ IDEA'],
  ['eclipse', 'Eclipse']
]

export const DOUBLE_SHIFT = 'Shift Shift'
export const DOUBLE_ALT = 'Alt Alt'

// scope: 'editor' actions run inside the code editor; 'global' actions run anywhere in the IDE.
export const KEYMAP_ACTIONS = [
  // Editor — lines
  { id: 'undo', label: 'Undo (revert last change)', group: 'Editor', scope: 'global' },
  { id: 'redo', label: 'Redo', group: 'Editor', scope: 'global' },
  { id: 'duplicateLine', label: 'Duplicate line or selection', group: 'Editor', scope: 'editor' },
  { id: 'deleteLine', label: 'Delete line', group: 'Editor', scope: 'editor' },
  { id: 'moveLineUp', label: 'Move line up', group: 'Editor', scope: 'editor' },
  { id: 'moveLineDown', label: 'Move line down', group: 'Editor', scope: 'editor' },
  { id: 'toggleComment', label: 'Toggle line comment', group: 'Editor', scope: 'editor' },
  { id: 'javaComment', label: 'Insert Javadoc / Java comment', group: 'Editor', scope: 'editor' },
  { id: 'formatCode', label: 'Format code', group: 'Editor', scope: 'editor' },
  { id: 'findInFile', label: 'Find in file', group: 'Editor', scope: 'editor' },
  { id: 'compileCheck', label: 'Run compiler check (Java)', group: 'Editor', scope: 'editor' },
  // Navigation / code
  { id: 'gotoDeclaration', label: 'Go to declaration or usages', group: 'Navigation', scope: 'editor' },
  { id: 'findUsages', label: 'Find usages (class or method)', group: 'Navigation', scope: 'editor' },
  { id: 'navigateBack', label: 'Navigate back', group: 'Navigation', scope: 'global' },
  { id: 'quickFix', label: 'Show quick fixes', group: 'Navigation', scope: 'editor' },
  { id: 'toggleBreakpoint', label: 'Toggle breakpoint', group: 'Run and debug', scope: 'editor' },
  // Search
  { id: 'searchEverywhere', label: 'Search everywhere (files)', group: 'Search', scope: 'global' },
  // Files and windows
  { id: 'saveFile', label: 'Save file', group: 'Files and windows', scope: 'global' },
  { id: 'closeTab', label: 'Close editor tab', group: 'Files and windows', scope: 'global' },
  { id: 'openFiles', label: 'Open or import files', group: 'Files and windows', scope: 'global' },
  { id: 'toggleFileTree', label: 'Show or hide file tree', group: 'Files and windows', scope: 'global' },
  { id: 'toggleAssistant', label: 'Show or hide AI chat', group: 'Files and windows', scope: 'global' },
  { id: 'toggleTerminal', label: 'Show or hide terminal', group: 'Files and windows', scope: 'global' },
  { id: 'openSettings', label: 'Open settings', group: 'Files and windows', scope: 'global' },
  // Run and debug
  { id: 'runApp', label: 'Run application', group: 'Run and debug', scope: 'global' },
  { id: 'debugApp', label: 'Debug application', group: 'Run and debug', scope: 'global' },
  { id: 'stopApp', label: 'Stop application', group: 'Run and debug', scope: 'global' },
  { id: 'toggleRunPanel', label: 'Show or hide run panel', group: 'Run and debug', scope: 'global' },
  { id: 'toggleDebugPanel', label: 'Show or hide debug panel', group: 'Run and debug', scope: 'global' },
  // Version control
  { id: 'commit', label: 'Commit changes', group: 'Version control', scope: 'global' },
  { id: 'openGitPanel', label: 'Open Git panel', group: 'Version control', scope: 'global' },
  { id: 'toggleGitLog', label: 'Show or hide Git log', group: 'Version control', scope: 'global' },
  { id: 'gitPull', label: 'Update project (Git pull)', group: 'Version control', scope: 'global' }
]

const INTELLIJ = {
  undo: ['Ctrl+Z', 'Meta+Z'],
  redo: ['Ctrl+Shift+Z', 'Meta+Shift+Z'],
  duplicateLine: ['Ctrl+D'],
  deleteLine: ['Ctrl+Y'],
  moveLineUp: ['Alt+Shift+Up'],
  moveLineDown: ['Alt+Shift+Down'],
  toggleComment: [DOUBLE_ALT, 'Ctrl+/'],
  javaComment: ['Alt+Enter'],
  formatCode: ['Ctrl+Alt+L'],
  findInFile: ['Ctrl+F'],
  compileCheck: ['Ctrl+F9'],
  gotoDeclaration: ['Ctrl+B', 'F4', 'F12', 'Ctrl+Enter'],
  findUsages: ['Alt+F7'],
  navigateBack: ['Alt+Left'],
  quickFix: ['Alt+Enter'],
  toggleBreakpoint: ['Ctrl+F8'],
  searchEverywhere: [DOUBLE_SHIFT, 'Ctrl+Shift+F', 'Ctrl+P'],
  saveFile: ['Ctrl+S'],
  closeTab: ['Ctrl+F4'],
  openFiles: ['Ctrl+O'],
  toggleFileTree: ['Alt+1'],
  toggleAssistant: ['Ctrl+J'],
  toggleTerminal: ['Alt+F12', 'Ctrl+`'],
  openSettings: ['Ctrl+Alt+S', 'Ctrl+,'],
  runApp: ['Shift+F10'],
  debugApp: ['Shift+F9'],
  stopApp: ['Ctrl+F2'],
  toggleRunPanel: ['Alt+4'],
  toggleDebugPanel: ['Alt+5'],
  commit: ['Ctrl+K'],
  openGitPanel: ['Ctrl+Shift+K'],
  toggleGitLog: ['Alt+9'],
  gitPull: ['Ctrl+T']
}

const ECLIPSE = {
  undo: ['Ctrl+Z', 'Meta+Z'],
  redo: ['Ctrl+Y', 'Ctrl+Shift+Z', 'Meta+Shift+Z'],
  duplicateLine: ['Ctrl+Alt+Down'],
  deleteLine: ['Ctrl+D'],
  moveLineUp: ['Alt+Up'],
  moveLineDown: ['Alt+Down'],
  toggleComment: [DOUBLE_ALT, 'Ctrl+/'],
  javaComment: ['Alt+Enter'],
  formatCode: ['Ctrl+Shift+F'],
  findInFile: ['Ctrl+F'],
  compileCheck: ['Ctrl+B'],
  gotoDeclaration: ['F3', 'F12'],
  findUsages: ['Ctrl+Shift+G'],
  navigateBack: ['Alt+Left'],
  quickFix: ['Ctrl+1'],
  toggleBreakpoint: ['Ctrl+Shift+B'],
  searchEverywhere: ['Ctrl+Shift+R', 'Ctrl+H'],
  saveFile: ['Ctrl+S'],
  closeTab: ['Ctrl+W', 'Ctrl+F4'],
  openFiles: ['Ctrl+O'],
  toggleFileTree: ['Alt+1'],
  toggleAssistant: ['Ctrl+J'],
  toggleTerminal: ['Ctrl+Alt+T', 'Ctrl+`'],
  openSettings: ['Ctrl+,'],
  runApp: ['Ctrl+F11'],
  debugApp: ['F11'],
  stopApp: ['Ctrl+F2'],
  toggleRunPanel: ['Alt+4'],
  toggleDebugPanel: ['Alt+5'],
  commit: ['Ctrl+Alt+C'],
  openGitPanel: ['Ctrl+Shift+K'],
  toggleGitLog: ['Alt+9'],
  gitPull: []
}

const PRESET_BINDINGS = { intellij: INTELLIJ, eclipse: ECLIPSE }

export const DEFAULT_KEYMAP = { preset: 'intellij', overrides: {} }

export function normalizeKeymap(value) {
  const preset = PRESET_BINDINGS[value?.preset] ? value.preset : DEFAULT_KEYMAP.preset
  const overrides = {}
  if (value?.overrides && typeof value.overrides === 'object') {
    for (const { id } of KEYMAP_ACTIONS) {
      const list = value.overrides[id]
      if (Array.isArray(list)) overrides[id] = list.filter((item) => typeof item === 'string' && item)
    }
  }
  return { preset, overrides }
}

export function presetBindings(preset, id) {
  return [...((PRESET_BINDINGS[preset] || INTELLIJ)[id] || [])]
}

// Resolved bindings for every action: { actionId: ['Ctrl+D', …] }
export function resolveKeymap(value) {
  const { preset, overrides } = normalizeKeymap(value)
  const out = {}
  for (const { id } of KEYMAP_ACTIONS) out[id] = overrides[id] ?? presetBindings(preset, id)
  return out
}

const KEY_NAMES = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  ' ': 'Space', Escape: 'Esc', Delete: 'Delete', Backspace: 'Backspace', Enter: 'Enter', Tab: 'Tab',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert'
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'])

// Turn a keyboard event into a binding string, or null for a lone modifier press.
export function eventToBinding(event) {
  if (MODIFIER_KEYS.has(event.key)) return null
  let key = KEY_NAMES[event.key]
  if (!key) {
    if (/^F\d{1,2}$/.test(event.key)) key = event.key
    else if (event.code?.startsWith('Digit')) key = event.code.slice(5)
    else if (event.code?.startsWith('Key')) key = event.code.slice(3)
    else if (event.code === 'Backquote') key = '`'
    else if (event.code === 'Comma') key = ','
    else if (event.code === 'Period') key = '.'
    else if (event.code === 'Slash') key = '/'
    else if (event.code === 'Minus') key = '-'
    else if (event.code === 'Equal') key = '='
    else if (event.key?.length === 1) key = event.key.toUpperCase()
    else key = event.key
  }
  const parts = []
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

// Find the action a key event triggers within a scope ('editor' | 'global').
export function actionForEvent(event, resolved, scope) {
  return actionsForEvent(event, resolved, scope)[0] || null
}

// Find all actions matching a key event within a scope ('editor' | 'global'), in registry order.
export function actionsForEvent(event, resolved, scope) {
  const binding = eventToBinding(event)
  if (!binding) return []
  return KEYMAP_ACTIONS
    .filter(({ id, scope: actionScope }) => actionScope === scope && resolved[id]?.includes(binding))
    .map(({ id }) => id)
}

export function actionLabel(id) {
  return KEYMAP_ACTIONS.find((action) => action.id === id)?.label || id
}

const CONTEXTUAL_PAIR = new Set(['quickFix', 'javaComment'])

// Other actions already using a binding (for conflict warnings).
export function bindingConflicts(resolved, binding, exceptId) {
  return KEYMAP_ACTIONS
    .filter(({ id }) => {
      if (id === exceptId) return false
      if (CONTEXTUAL_PAIR.has(exceptId) && CONTEXTUAL_PAIR.has(id) && binding === 'Alt+Enter') return false
      return resolved[id]?.includes(binding)
    })
    .map(({ id }) => id)
}

// Tracks double-tapping a lone modifier key ('Shift' | 'Alt'). Returns true on the second tap within 450 ms.
export function createDoubleKeyDetector(targetKey) {
  let last = 0
  return (event) => {
    if (event.type === 'keydown') {
      if (event.key !== targetKey) { last = -1; return false }
      if (event.repeat) return false
      const otherMods =
        event.ctrlKey || event.metaKey ||
        (targetKey !== 'Shift' && event.shiftKey) ||
        (targetKey !== 'Alt' && event.altKey)
      if (otherMods) return false
      const now = Date.now()
      if (last > 0 && now - last < 450 && now - last > 40) { last = 0; return true }
      last = now
    }
    return false
  }
}

// Tracks double-tapping Shift. Returns true on the second tap within 450 ms.
export function createDoubleShiftDetector() {
  return createDoubleKeyDetector('Shift')
}

// Tracks double-tapping Alt. Returns true on the second tap within 450 ms.
export function createDoubleAltDetector() {
  return createDoubleKeyDetector('Alt')
}
