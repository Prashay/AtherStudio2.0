import React from 'react'

// Stroke icons used by the modern popups (24×24 grid, currentColor).
const icons = {
  project: 'M12 3 3 7.5 12 12l9-4.5z M3 12l9 4.5 9-4.5 M3 16.5 12 21l9-4.5',
  maven: 'M4 7l8-4 8 4-8 4z M4 12l8 4 8-4 M4 17l8 4 8-4',
  java: 'M6 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M17 11h1.5a2.5 2.5 0 0 1 0 5H17 M9 3c0 1.5 1.5 1.5 1.5 3S9 7.5 9 9 M13 3c0 1.5 1.5 1.5 1.5 3S13 7.5 13 9',
  folder: 'M3.5 7.5a2 2 0 0 1 2-2h3.8l1.7 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z',
  folderPlus: 'M3.5 7.5a2 2 0 0 1 2-2h3.8l1.7 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z M12 10.5v5 M9.5 13h5',
  folderOpen: 'M3.5 7.5a2 2 0 0 1 2-2h3.8l1.7 2h6.5a2 2 0 0 1 2 2v1 M3.5 7.5v9a2 2 0 0 0 2 2h12l3-8H7.5l-4 8',
  file: 'M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M14 3v5h5',
  tag: 'M3 12V4h8l10 10-8 8z M7.5 8.5h.01',
  close: 'M6 6l12 12 M18 6 6 18',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 9v4 M12 17h.01 M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  pencil: 'M4 20h4L19 9l-4-4L4 16z M14 6l4 4',
  settings: 'M4 7h6 M14 7h6 M4 12h10 M18 12h2 M4 17h3 M11 17h9',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.4-4-7.8-9-7.8z M7.5 11.5h.01 M10 7.5h.01 M14.5 7.5h.01 M17 11h.01',
  brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 0V5a1 1 0 0 0-3-1z M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 0V5a1 1 0 0 1 3-1z',
  code: 'M8 8l-4 4 4 4 M16 8l4 4-4 4 M13.5 5l-3 14',
  key: 'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M12 11v10 M12 15h3 M12 18h2',
  archive: 'M3 4h18v4H3z M5 8v11h14V8 M10 12h4',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  sidebar: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 4v16',
  panelRight: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M15 4v16',
  structure: 'M4 5h6 M4 12h6 M4 19h6 M14 5h6 M16 12h4 M16 19h4 M14 5v14',
  search: 'M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z M14.5 14.5 20 20',
  play: 'M7 4.5v15l12-7.5z',
  bug: 'M8 9h8v6a4 4 0 0 1-8 0z M9 9V7.5a3 3 0 0 1 6 0V9 M4 13h4 M16 13h4 M5 8l3 2 M19 8l-3 2 M5 19l3-2 M19 19l-3-2 M12 11v8',
  hammer: 'M14 6l4 4 M3 21l9-9 M11 4l2-1 6 6-1 2-3-3-2 2-3-3 2-2z',
  terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M7 10l3 2-3 2 M12 15h5',
  git: 'M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9',
  more: 'M12 5h.01 M12 12h.01 M12 19h.01',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l3 3',
  plus: 'M12 5v14 M5 12h14',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01',
  chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  stop: 'M7 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.5L4 8 M4 3v5h5 M4 13a8 8 0 0 0 14.6 4.5L20 16 M20 21v-5h-5',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  save: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7 3v5h8V3 M7 21v-7h10v7',
  download: 'M12 4v11 M7 10l5 5 5-5 M4 20h16',
  eyeOff: 'M3 3l18 18 M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-2.4 3 M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a9 9 0 0 0 4.4-1.1 M9.9 9.9a3 3 0 0 0 4.2 4.2',
  eye: 'M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  lock: 'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z M8 11V7a4 4 0 0 1 8 0v4',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  zap: 'M13 2 4 14h7l-1 8 9-12h-7z',
  thumbsUp: 'M7 11v10H4V11z M7 11l4-8a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7',
  thumbsDown: 'M7 13V3H4v10z M7 13l4 8a2 2 0 0 0 2-2v-4h5.5a2 2 0 0 0 2-2.3l-1.2-7a2 2 0 0 0-2-1.7H7',
  volume: 'M4 9h4l5-4v14l-5-4H4z M16 9a4 4 0 0 1 0 6 M19 6a8 8 0 0 1 0 12',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 21V5 M8 7h7',
  columns: 'M4 4h16v16H4z M12 4v16',
  bot: 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M12 8V4 M10 4h4 M9 13h.01 M15 13h.01 M9 17h6',
  inbox: 'M3 13l3-8h12l3 8 M3 13v6h18v-6 M3 13h5l1 3h6l1-3h5',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6',
  flask: 'M9 3h6 M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3 M7.5 15h9',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M11 18h2',
  monitor: 'M3 4h18v12H3z M8 20h8 M12 16v4',
  rocket: 'M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2 M9 15l-3-3c1-4 4-8 10-9 1 0 2 1 2 2-1 6-5 9-9 10z M15 9h.01',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3a14 14 0 0 1 0 18 M12 3a14 14 0 0 0 0 18',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0',
  gift: 'M4 11h16v10H4z M3 7h18v4H3z M12 7v14 M12 7S10 3 8 3a2 2 0 0 0 0 4 M12 7s2-4 4-4a2 2 0 0 1 0 4',
  cloud: 'M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  swap: 'M7 4 3 8l4 4 M3 8h14 M17 20l4-4-4-4 M21 16H7',
  minus: 'M5 12h14',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M5.6 5.6l12.8 12.8',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronRight: 'M9 6l6 6-6 6',
  chevronUp: 'M6 15l6-6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  send: 'M5 12h14 M13 6l6 6-6 6',
  arrowUp: 'M12 19V5 M6 11l6-6 6 6',
  scissors: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M8.1 7.9 20 20 M8.1 16.1 20 4',
  clipboard: 'M9 4h6v3H9z M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3'
}

// Picks an icon for a menu entry from its label so every menu shares one icon language.
const MENU_ICON_RULES = [
  [/^(new )?project…|new project/i, 'project'],
  [/java class|kotlin/i, 'java'],
  [/directory|folder/i, 'folderPlus'],
  [/html/i, 'code'],
  [/http request|resource bundle|scratch|^(new )?file…/i, 'file'],
  [/existing sources|open project|browse server|^open\b|open file/i, 'folderOpen'],
  [/save/i, 'save'],
  [/debug/i, 'bug'],
  [/^run\b|run application|run '/i, 'play'],
  [/configuration|settings|preferences/i, 'settings'],
  [/close/i, 'close'],
  [/^cut$/i, 'scissors'],
  [/copy/i, 'copy'],
  [/paste/i, 'clipboard'],
  [/replace/i, 'swap'],
  [/find|search/i, 'search'],
  [/rename|refactor|edit markdown|put label/i, 'pencil'],
  [/reformat|format code/i, 'code'],
  [/optimi[sz]e/i, 'zap'],
  [/delete/i, 'trash'],
  [/reload|refresh|repair|invalidate/i, 'refresh'],
  [/history/i, 'history'],
  [/bookmark/i, 'star'],
  [/terminal/i, 'terminal'],
  [/explorer|file manager|open in/i, 'external'],
  [/maven|lifecycle/i, 'maven'],
  [/rebuild|build/i, 'hammer'],
  [/commit/i, 'git'],
  [/push/i, 'arrowUp'],
  [/pull|update project/i, 'download'],
  [/fetch/i, 'swap'],
  [/git|log|branch/i, 'git'],
  [/structure/i, 'structure'],
  [/toggle project|^project$/i, 'sidebar'],
  [/ai chat|assistant|agent/i, 'sparkle'],
  [/keys|token/i, 'key'],
  [/install|get app/i, 'download'],
  [/compare/i, 'columns'],
  [/sources root|resources root|excluded|mark directory/i, 'tag'],
  [/window|toggle/i, 'sidebar']
]
export function menuIconFor(label = '') {
  const text = String(label)
  for (const [pattern, icon] of MENU_ICON_RULES) if (pattern.test(text)) return icon
  return null
}


const DUOTONE_ICONS = {
  sparkle: (
    <>
      <path d="M12 3c.7 4.2 2.8 6.3 7 7-4.2.7-6.3 2.8-7 7-.7-4.2-2.8-6.3-7-7 4.2-.7 6.3-2.8 7-7Z" fill="currentColor" fillOpacity="0.16" />
      <path d="M18.5 15.5c.3 1.4 1.1 2.2 2.5 2.5-1.4.3-2.2 1.1-2.5 2.5-.3-1.4-1.1-2.2-2.5-2.5 1.4-.3 2.2-1.1 2.5-2.5Z" fill="currentColor" fillOpacity="0.24" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" fill="currentColor" fillOpacity="0.14" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  key: (
    <>
      <circle cx="15.5" cy="8.5" r="4.5" fill="currentColor" fillOpacity="0.16" />
      <circle cx="16.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <path d="m12.3 11.7-7.8 7.8a1.2 1.2 0 0 0 0 1.7l.3.3a1.2 1.2 0 0 0 1.7 0L9 19l1.5 1.5L12 19l-1.5-1.5 2.3-2.3" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h6M14 7h6M4 12h10M18 12h2M4 17h3M11 17h9" />
      <circle cx="12" cy="7" r="2" fill="currentColor" fillOpacity="0.18" />
      <circle cx="16" cy="12" r="2" fill="currentColor" fillOpacity="0.18" />
      <circle cx="9" cy="17" r="2" fill="currentColor" fillOpacity="0.18" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="8" strokeOpacity="0.18" fill="currentColor" fillOpacity="0.14" />
      <path d="M4.6 9A8 8 0 1 1 6.3 17.6M4 4.5V9h4.5M12 8v4l2.8 2.2" />
    </>
  ),
  play: (
    <path d="M7.5 5.4c0-.9 1-1.4 1.7-.9l10 6.6c.6.4.6 1.4 0 1.8l-10 6.6c-.7.5-1.7 0-1.7-.9V5.4Z" fill="currentColor" fillOpacity="0.3" />
  ),
  bug: (
    <>
      <rect x="8" y="8" width="8" height="10" rx="4" fill="currentColor" fillOpacity="0.16" />
      <path d="M9.5 8V6.5a2.5 2.5 0 0 1 5 0V8M4.5 11.5H8M16 11.5h3.5M5 16.5l3-1.5M19 16.5l-3-1.5M12 11v7" />
    </>
  ),
  stop: (
    <rect x="6.5" y="6.5" width="11" height="11" rx="3" fill="currentColor" fillOpacity="0.3" />
  ),
  terminal: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" fill="currentColor" fillOpacity="0.16" />
      <path d="m7.5 10 3 2.5-3 2.5M12.5 15h4" />
    </>
  ),
  git: (
    <>
      <circle cx="6.5" cy="6" r="2.3" fill="currentColor" fillOpacity="0.18" />
      <circle cx="17.5" cy="8" r="2.3" fill="currentColor" fillOpacity="0.18" />
      <circle cx="6.5" cy="18" r="2.3" fill="currentColor" fillOpacity="0.18" />
      <path d="M6.5 8.5v7M17.5 10.5c0 4-3.5 5-11 5" />
    </>
  ),
  java: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4.5" fill="currentColor" fillOpacity="0.16" />
      <path d="M13.5 8.5v5a2.5 2.5 0 0 1-5 0" />
      <circle cx="13.5" cy="6.2" r="0.9" fill="currentColor" stroke="none" />
    </>
  )
}

export default function PopIcon({ name, size = 18, className = '', strokeWidth = 1.75 }) {
  const custom = DUOTONE_ICONS[name]
  const d = icons[name] || icons.file
  return (
    <svg className={`pop-icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {custom || d.split(/ (?=M)/).map((part, index) => <path key={index} d={part} />)}
    </svg>
  )
}
