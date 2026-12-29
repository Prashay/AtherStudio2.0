import React, { useEffect, useMemo, useRef, useState } from 'react'
import PopIcon from './PopupIcons.jsx'

export default function SymbolUsagesDialog({ symbol, kind, items = [], onSelect, onClose }) {
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState('all') // 'all' | 'usages' | 'defs'
  const [selected, setSelected] = useState(0)
  const dialogRef = useRef(null)
  const listRef = useRef(null)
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

  const counts = useMemo(() => {
    const defs = items.filter((item) => item.isDef).length
    const usages = items.length - defs
    return { all: items.length, usages, defs }
  }, [items])

  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return items.filter((item) => {
      if (tab === 'usages' && item.isDef) return false
      if (tab === 'defs' && !item.isDef) return false
      if (!needle) return true
      return item.path.toLowerCase().includes(needle) || item.preview.toLowerCase().includes(needle)
    })
  }, [items, tab, filter])

  useEffect(() => {
    setSelected(0)
  }, [tab, filter])

  useEffect(() => {
    listRef.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const pick = (item) => {
    if (!item) return
    onClose()
    onSelect(item)
  }

  const isOutsideDialog = (event, dialog) => {
    const r = dialog.getBoundingClientRect()
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal search-everywhere search-everywhere-dialog symbol-usages-dialog"
      aria-label={`Usages and declarations of ${symbol}`}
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
          <PopIcon name={kind === 'class' ? 'code' : 'search'} size={16} />
        </span>
        <input
          autoFocus
          aria-label={`Filter usages of ${symbol}`}
          placeholder={`Filter ${counts.all} matches for ${symbol}…`}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'Enter') {
              event.preventDefault()
              pick(filtered[selected])
            } else if (event.key === 'Tab') {
              event.preventDefault()
              const tabs = ['all', 'usages', 'defs']
              const next = (tabs.indexOf(tab) + (event.shiftKey ? -1 : 1) + tabs.length) % tabs.length
              setTab(tabs[next])
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const dir = event.key === 'ArrowDown' ? 1 : -1
              setSelected((idx) => Math.max(0, Math.min(filtered.length - 1, idx + dir)))
            }
          }}
        />
        <button type="button" className="search-everywhere-esc" onClick={onClose} aria-label="Close Usages">
          <kbd>ESC</kbd>
        </button>
      </div>

      <div className="search-everywhere-tabs" role="tablist" aria-label="Symbol match filter">
        {[
          { id: 'all', label: `All (${counts.all})` },
          { id: 'usages', label: `Usages (${counts.usages})` },
          { id: 'defs', label: `Definitions (${counts.defs})` }
        ].map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`search-everywhere-tab ${tab === id ? 'is-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <ul ref={listRef} className="search-everywhere-list">
        {filtered.map((item, index) => (
          <li key={`${item.path}:${item.line}:${item.offset ?? index}`}>
            <button type="button" className={index === selected ? 'on' : ''} onClick={() => pick(item)}>
              <span className="search-everywhere-item-main">
                <span className={`search-everywhere-kind ${item.isDef ? 'is-action' : 'is-file'}`}>
                  {item.isDef ? 'Def' : 'Use'}
                </span>
                <span className="search-everywhere-item-name" title={item.preview}>
                  {item.preview}
                </span>
              </span>
              <small title={`${item.path}:${item.line}`}>
                {item.path.split(/[\\/]/).pop()}:{item.line}
              </small>
            </button>
          </li>
        ))}
      </ul>

      {!filtered.length && <p className="search-everywhere-empty">No matching declarations or usages.</p>}

      <footer className="search-everywhere-foot" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
        <span><kbd>↵</kbd> Jump</span>
        <span><kbd>Tab</kbd> Filter</span>
        <span><kbd>Esc</kbd> Close</span>
      </footer>
    </dialog>
  )
}
