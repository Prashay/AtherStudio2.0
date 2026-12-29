import React from 'react'

const paths = {
  folder: 'M3.5 7.5a2 2 0 0 1 2-2h3.8l1.7 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z',
  package: 'M3.5 7.5a2 2 0 0 1 2-2h3.8l1.7 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z M9 12.5h6v4H9z',
  file: 'M6 4a1 1 0 0 1 1-1h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4z M14 3v5h4',
  method: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z M8 15V9l4 4 4-4v6',
  reload: 'M19 9a8 8 0 1 0 1 7m-1-12v5h-5',
  offline: 'm3 3 18 18M4 10a13 13 0 0 1 4-2m4-1a14 14 0 0 1 8 3m-13 4a8 8 0 0 1 5-2m-1 6h2',
  skip: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M6 18 18 6',
  expand: 'm8 9 4-4 4 4m-8 6 4 4 4-4',
  collapse: 'm8 5 4 4 4-4m-8 14 4-4 4 4',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  next: 'M4 15v-3a5 5 0 0 1 5-5h10m-4-4 4 4-4 4M5 19h14',
  into: 'M12 3v12m-5-5 5 5 5-5M5 20h14',
  out: 'M12 15V3m-5 5 5-5 5 5M5 20h14',
  breakpoint: 'M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  docker: 'M4 13h16c0 4-3.5 6-8 6s-8-2-8-6z M7 10h2v2H7z M10 10h2v2h-2z M13 10h2v2h-2z M10 7h2v2h-2z',
  yaml: 'M6 4a1 1 0 0 1 1-1h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4z M14 3v5h4 M9 13h6 M9 16h4',
  xml: 'M8 8l-4 4 4 4 M16 8l4 4-4 4 M13 7l-2 10',
  image: 'M4 5h16v14H4z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M4 16l4.5-4.5 3.5 3.5 3-3 5 4',
  text: 'M6 4a1 1 0 0 1 1-1h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4z M14 3v5h4 M8 11h8 M8 14h8 M8 17h5'
}

export function fileIconName(name = '', isDir = false, isPackage = false) {
  if (isDir) {
    if (name === 'target' || name === 'build' || name === 'dist') return 'folder-target'
    return isPackage ? 'package' : 'folder'
  }
  const lower = name.toLowerCase()
  if (lower === 'pom.xml') return 'maven'
  if (lower.startsWith('dockerfile') || lower.includes('docker-compose')) return 'docker'
  if (lower.endsWith('.java')) return 'java'
  if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) return 'json'
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml'
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html'
  if (lower.endsWith('.xml') || lower.endsWith('.svg')) return 'xml'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown'
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'js'
  if (lower.endsWith('.jsx') || lower.endsWith('. tsx') || lower.endsWith('.ts')) return 'ts'
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css'
  if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.gif') || lower.endsWith('.ico') || lower.endsWith('.webp')) return 'image'
  if (lower.endsWith('.properties') || lower.endsWith('.env') || lower.endsWith('.conf') || lower.endsWith('.ini') || lower === 'cname' || lower === 'license') return 'text'
  return 'file'
}

export default function TreeIcon({ name }) {
  if (name === 'maven') return <i aria-hidden="true" className="tree-maven-mark">m</i>
  if (name === 'json') return <i aria-hidden="true" className="tree-badge-icon tree-json-mark">{'{}'}</i>
  if (name === 'html') return <i aria-hidden="true" className="tree-badge-icon tree-html-mark">{'<>'}</i>
  if (name === 'markdown') return <i aria-hidden="true" className="tree-badge-icon tree-md-mark">{'M↓'}</i>
  if (name === 'js') return <i aria-hidden="true" className="tree-badge-icon tree-js-mark">{'JS'}</i>
  if (name === 'ts') return <i aria-hidden="true" className="tree-badge-icon tree-ts-mark">{'TS'}</i>
  if (name === 'css') return <i aria-hidden="true" className="tree-badge-icon tree-css-mark">{'#'}</i>

  const svgProps = {
    'aria-hidden': true,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round',
    strokeLinejoin: 'round'
  }

  if (name === 'play') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-play" width="15" height="15">
        <path d="M7.5 5.4c0-.9 1-1.4 1.7-.9l10 6.6c.6.4.6 1.4 0 1.8l-10 6.6c-.7.5-1.7 0-1.7-.9V5.4Z" fill="currentColor" fillOpacity="0.32" />
      </svg>
    )
  }
  if (name === 'debug') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-debug" width="15" height="15">
        <rect x="8" y="8" width="8" height="10" rx="4" fill="currentColor" fillOpacity="0.16" />
        <path d="M9.5 8V6.5a2.5 2.5 0 0 1 5 0V8M4.5 11.5H8M16 11.5h3.5M5 16.5l3-1.5M19 16.5l-3-1.5M12 11v7" />
      </svg>
    )
  }
  if (name === 'stop') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-stop" width="14" height="14">
        <rect x="6.5" y="6.5" width="11" height="11" rx="3" fill="currentColor" fillOpacity="0.32" />
      </svg>
    )
  }
  if (name === 'java') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-java" width="15" height="15">
        <rect x="4" y="4" width="16" height="16" rx="4.5" fill="currentColor" fillOpacity="0.16" />
        <path d="M13.5 8.5v5a2.5 2.5 0 0 1-5 0" />
        <circle cx="13.5" cy="6.2" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (name === 'execute') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-execute" width="15" height="15">
        <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" fill="currentColor" fillOpacity="0.16" />
        <path d="m7.5 10 3 2.5-3 2.5M12.5 15h4" />
      </svg>
    )
  }
  if (name === 'ai' || name === 'sparkles' || name === 'assistant') {
    return (
      <svg {...svgProps} className="tree-svg-icon tree-svg-ai" width="16" height="16">
        <path d="M12 3c.7 4.2 2.8 6.3 7 7-4.2.7-6.3 2.8-7 7-.7-4.2-2.8-6.3-7-7 4.2-.7 6.3-2.8 7-7Z" fill="currentColor" fillOpacity="0.16" />
        <path d="M18.5 15.5c.3 1.4 1.1 2.2 2.5 2.5-1.4.3-2.2 1.1-2.5 2.5-.3-1.4-1.1-2.2-2.5-2.5 1.4-.3 2.2-1.1 2.5-2.5Z" fill="currentColor" fillOpacity="0.24" />
      </svg>
    )
  }
  if (name === 'folder' || name === 'folder-target') {
    return (
      <svg {...svgProps} className={name === 'folder-target' ? 'tree-target-folder' : 'tree-svg-icon tree-svg-folder'} width="15" height="15">
        <path d={paths.folder} fill="currentColor" fillOpacity="0.14" />
      </svg>
    )
  }
  const d = paths[name] || paths.file
  return <svg {...svgProps} className={`tree-svg-icon tree-svg-${name}`} width="15" height="15"><path d={d} /></svg>
}
