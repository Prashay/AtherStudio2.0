import React, { useEffect, useMemo, useRef, useState } from 'react'
import PopIcon from './PopupIcons.jsx'

function isSubsequence(needle, haystack) {
  let ni = 0
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++
  }
  return ni === needle.length
}

function matchRank(item, needle, tokens) {
  const nameLower = item.name.toLowerCase()
  const dotIdx = nameLower.lastIndexOf('.')
  const stemLower = dotIdx > 0 ? nameLower.slice(0, dotIdx) : nameLower
  const pathLower = (item.path || '').toLowerCase()

  if (stemLower === needle) return 0
  if (nameLower === needle) return 1
  if (nameLower.startsWith(needle)) return 2
  if (nameLower.includes(needle)) return 3
  if (tokens.length > 1 && tokens.every((t) => nameLower.includes(t))) return 4
  if (pathLower.includes(needle) || (tokens.length > 1 && tokens.every((t) => pathLower.includes(t)))) return 5
  if (needle.length >= 2 && isSubsequence(needle.replace(/\s+/g, ''), stemLower)) return 6
  return -1
}

export default function SearchEverywhere({ tree, tabs = [], workspace = null, openProjects = [], actions = [], applications = [], onRunApplication, onOpen, onClose }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [activeTab, setActiveTab] = useState('all') // 'all' | 'files' | 'actions'
  const [serverFiles, setServerFiles] = useState([])
  const dialogRef = useRef(null)
  const list = useRef(null)
  const pressedOutsideRef = useRef(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) {
      try {
        dialog.showModal()
      } catch {
        // Ignore if already open or detached in tests
      }
    }
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  // Fetch all files from the server so we aren't limited to expanded tree nodes
  useEffect(() => {
    let active = true
    fetch('/api/files')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.files)) {
          setServerFiles(data.files)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const files = useMemo(() => {
    const entries = new Map()
    const addEntry = (filePath, projectRoot = workspace?.root || '', projectName = '') => {
      if (!filePath) return
      const key = `${projectRoot}::${filePath}`
      if (entries.has(key)) return
      const name = filePath.split(/[\\/]/).pop() || filePath
      entries.set(key, { path: filePath, name, projectRoot, projectName })
    }

    // 1. Add all server files for the active project
    for (const p of serverFiles) {
      addEntry(p, workspace?.root || '', workspace?.name || '')
    }

    // 2. Add open tabs
    for (const { path } of tabs) {
      addEntry(path, workspace?.root || '', workspace?.name || '')
    }

    // 3. Walk active tree and any other open projects in the window
    const visit = (node, projectRoot, projectName) => {
      if (!node) return
      if (node.type === 'file') addEntry(node.path, projectRoot, projectName)
      else node.children?.forEach((c) => visit(c, projectRoot, projectName))
    }
    if (tree) visit(tree, workspace?.root || '', workspace?.name || '')
    for (const proj of openProjects) {
      if (!proj?.root || proj.root === workspace?.root) continue
      visit(proj.tree, proj.root, proj.name)
      proj.tabs?.forEach((t) => addEntry(t.path, proj.root, proj.name))
    }

    const appPaths = new Set(applications.map((a) => a.path))
    const multiProject = openProjects.length > 1
    return Array.from(entries.values(), ({ path, name, projectRoot, projectName }) => {
      const parts = path.split(/[\\/]/)
      const folder = parts.slice(0, -1).join('/')
      const isMain = (!projectRoot || projectRoot === workspace?.root) && appPaths.has(path)
      const locationPrefix = multiProject && projectName ? `[${projectName}] ` : ''
      return {
        type: 'file',
        isMain,
        name,
        path,
        projectRoot,
        folder: locationPrefix + (folder ? `${folder}/` : ''),
        run: () => onOpen(path, projectRoot)
      }
    })
  }, [serverFiles, tabs, tree, workspace, openProjects, applications, onOpen])

  const actionItems = useMemo(
    () => [
      ...applications.map((app) => {
        const simple = app.className.split('.').at(-1)
        return {
          type: 'action',
          name: `Run '${simple}.main()'`,
          path: app.path,
          folder: app.className,
          run: () => onRunApplication?.(app)
        }
      }),
      ...actions.map((act) => ({
        type: 'action',
        name: act.name,
        path: '',
        folder: '',
        run: act.run
      }))
    ],
    [actions, applications, onRunApplication]
  )

  const needle = query.trim().toLowerCase()

  const results = useMemo(() => {
    let pool = []
    if (activeTab === 'all') pool = [...files, ...actionItems]
    else if (activeTab === 'files') pool = files
    else if (activeTab === 'actions') pool = actionItems

    if (!needle) {
      return pool.slice(0, 60)
    }

    const tokens = needle.split(/\s+/).filter(Boolean)
    return pool
      .map((item) => ({ item, rank: matchRank(item, needle, tokens) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank
        if (a.item.type !== b.item.type) return a.item.type === 'file' ? -1 : 1
        const aName = a.item.name.toLowerCase()
        const bName = b.item.name.toLowerCase()
        if (aName.length !== bName.length) return aName.length - bName.length
        return aName.localeCompare(bName)
      })
      .map(({ item }) => item)
      .slice(0, 60)
  }, [activeTab, files, actionItems, needle])

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const run = (item) => {
    if (!item) return
    onClose()
    item.run()
  }

  const isOutsideDialog = (event, dialog) => {
    const r = dialog.getBoundingClientRect()
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal search-everywhere search-everywhere-dialog"
      aria-label="Search Everywhere"
      closedby="any"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClose={onClose}
      onPointerDown={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isOutsideDialog(event, event.currentTarget)
        }
      }}
      onPointerUp={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutsideRef.current && isOutsideDialog(event, event.currentTarget)) {
          onClose()
        }
        pressedOutsideRef.current = false
      }}
    >
      <div className="search-everywhere-input-row">
        <span className="search-everywhere-glyph" aria-hidden="true">
          <PopIcon name="search" size={16} />
        </span>
        <input
          autoFocus
          aria-label="Search all files and actions"
          placeholder="Search files, classes, and commands…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelected(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              run(results[selected])
            }
            if (event.key === 'Tab') {
              event.preventDefault()
              const tabsList = ['all', 'files', 'actions']
              const nextIndex = (tabsList.indexOf(activeTab) + (event.shiftKey ? -1 : 1) + tabsList.length) % tabsList.length
              setActiveTab(tabsList[nextIndex])
              setSelected(0)
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const direction = event.key === 'ArrowDown' ? 1 : -1
              setSelected((index) => Math.max(0, Math.min(results.length - 1, index + direction)))
            }
          }}
        />
        <button type="button" className="search-everywhere-esc" onClick={onClose} aria-label="Close Search Everywhere">
          <kbd>ESC</kbd>
        </button>
      </div>

      <div className="search-everywhere-tabs" role="tablist" aria-label="Search filters">
        {[
          { id: 'all', label: 'All' },
          { id: 'files', label: 'Files' },
          { id: 'actions', label: 'Actions' }
        ].map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`search-everywhere-tab ${activeTab === id ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab(id)
              setSelected(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <ul ref={list} className="search-everywhere-list">
        {results.map((item, index) => (
          <li key={(item.path || item.name) + ':' + index}>
            <button type="button" className={index === selected ? 'on' : ''} onClick={() => run(item)}>
              <span className="search-everywhere-item-main">
                <span className={`search-everywhere-kind is-${item.type}`}>
                  {item.type === 'action' ? 'Cmd' : item.isMain ? 'Main' : 'File'}
                </span>
                <span className="search-everywhere-item-name">{item.name}</span>
              </span>
              <small title={item.path || item.name}>
                {item.folder || (item.type === 'file' ? 'Workspace' : 'Action')}
              </small>
            </button>
          </li>
        ))}
      </ul>

      {!results.length && <p className="search-everywhere-empty">No matching files or commands.</p>}

      <footer className="search-everywhere-foot" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
        <span><kbd>↵</kbd> Open</span>
        <span><kbd>Tab</kbd> Filter</span>
        <span><kbd>Esc</kbd> Close</span>
      </footer>
    </dialog>
  )
}
