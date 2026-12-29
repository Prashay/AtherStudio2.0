import React, { useEffect, useMemo, useState } from 'react'
import PopIcon from './PopupIcons.jsx'
import {
  KEYMAP_ACTIONS, KEYMAP_PRESETS, DOUBLE_SHIFT, DOUBLE_ALT,
  normalizeKeymap, resolveKeymap, presetBindings, eventToBinding,
  bindingConflicts, actionLabel, createDoubleShiftDetector, createDoubleAltDetector
} from './keymap.js'

const showBinding = (binding) =>
  binding === DOUBLE_SHIFT ? 'Double Shift' : binding === DOUBLE_ALT ? 'Double Alt' : binding

// Settings → Keymap: choose IntelliJ or Eclipse shortcuts, then add, remove or reset any binding.
export default function KeymapSettings({ value, onChange }) {
  const keymap = normalizeKeymap(value)
  const resolved = useMemo(() => resolveKeymap(keymap), [value])
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState(null) // action id waiting for a key press
  const [notice, setNotice] = useState(null) // { id, text }

  const setBindings = (id, list) => {
    const overrides = { ...keymap.overrides }
    const preset = presetBindings(keymap.preset, id)
    const same = list.length === preset.length && list.every((item, index) => item === preset[index])
    if (same) delete overrides[id]
    else overrides[id] = list
    onChange({ ...keymap, overrides })
  }

  const addBinding = (id, binding) => {
    const current = resolved[id] || []
    if (current.includes(binding)) return
    const conflicts = bindingConflicts(resolved, binding, id)
    setBindings(id, [...current, binding])
    setNotice(conflicts.length
      ? { id, text: `${showBinding(binding)} is also used by: ${conflicts.map(actionLabel).join(', ')}.` }
      : null)
  }

  // Record the next key press for an action. Escape cancels; double-tapping Shift or Alt records double-tap bindings.
  useEffect(() => {
    if (!recording) return
    const doubleShift = createDoubleShiftDetector()
    const doubleAlt = createDoubleAltDetector()
    const onKey = (event) => {
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        setRecording(null)
        return
      }
      if (doubleShift(event)) {
        addBinding(recording, DOUBLE_SHIFT)
        setRecording(null)
        return
      }
      if (doubleAlt(event)) {
        addBinding(recording, DOUBLE_ALT)
        setRecording(null)
        return
      }
      const binding = eventToBinding(event)
      if (!binding) return
      addBinding(recording, binding)
      setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const needle = query.trim().toLowerCase()
  const groups = []
  for (const action of KEYMAP_ACTIONS) {
    const bindings = resolved[action.id] || []
    if (needle && !action.label.toLowerCase().includes(needle) &&
        !bindings.some((binding) => showBinding(binding).toLowerCase().includes(needle))) continue
    let group = groups.find((item) => item.name === action.group)
    if (!group) groups.push(group = { name: action.group, actions: [] })
    group.actions.push(action)
  }
  const customCount = Object.keys(keymap.overrides).length

  return (
    <div className="settings-section keymap-settings">
      <div className="settings-field">
        <label>Keymap</label>
        <p className="field-desc">Start from IntelliJ IDEA or Eclipse shortcuts, then change any of them. Changes apply when you save.</p>
        <div className="keymap-presets" role="radiogroup" aria-label="Keymap preset">
          {KEYMAP_PRESETS.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={keymap.preset === id}
              className={`theme-chip ${keymap.preset === id ? 'active' : ''}`}
              onClick={() => {
                if (keymap.preset === id) return
                // Custom shortcuts belong to the preset they were made on; switching starts clean.
                if (customCount && !window.confirm(`Switch to ${label}? Your ${customCount} custom shortcut${customCount === 1 ? '' : 's'} will be reset.`)) return
                onChange({ preset: id, overrides: {} })
                setNotice(null)
              }}>
              <span className="theme-name">{label}</span>
            </button>
          ))}
        </div>
        <div className="keymap-toolbar">
          <input type="search" className="settings-input" placeholder="Search actions or shortcuts"
            value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search shortcuts" />
          <button type="button" className="ghost tiny" disabled={!customCount}
            onClick={() => { onChange({ ...keymap, overrides: {} }); setNotice(null) }}>
            <PopIcon name="refresh" size={13} /> Reset all{customCount ? ` (${customCount})` : ''}
          </button>
        </div>
      </div>

      {groups.map((group) => (
        <div className="settings-field keymap-group" key={group.name}>
          <label>{group.name}</label>
          <ul className="keymap-list">
            {group.actions.map((action) => {
              const bindings = resolved[action.id] || []
              const custom = action.id in keymap.overrides
              return (
                <li key={action.id} className={`keymap-row${custom ? ' is-custom' : ''}`}>
                  <span className="keymap-label">
                    {action.label}
                    {custom && <span className="keymap-custom-tag">Custom</span>}
                  </span>
                  <span className="keymap-bindings">
                    {bindings.length === 0 && recording !== action.id && <span className="keymap-none">None</span>}
                    {bindings.map((binding) => {
                      const clash = bindingConflicts(resolved, binding, action.id).length > 0
                      return (
                        <span key={binding} className={`keymap-chip${clash ? ' is-conflict' : ''}`}
                          title={clash ? `Also used by: ${bindingConflicts(resolved, binding, action.id).map(actionLabel).join(', ')}` : undefined}>
                          <kbd>{showBinding(binding)}</kbd>
                          <button type="button" aria-label={`Remove ${showBinding(binding)} from ${action.label}`}
                            onClick={() => setBindings(action.id, bindings.filter((item) => item !== binding))}>
                            <PopIcon name="close" size={10} />
                          </button>
                        </span>
                      )
                    })}
                    {recording === action.id && <span className="keymap-chip is-recording"><kbd>Press keys… (Esc cancels)</kbd></span>}
                  </span>
                  <span className="keymap-actions">
                    <button type="button" className="ghost tiny" aria-label={`Add shortcut for ${action.label}`}
                      title="Add shortcut" onClick={() => { setNotice(null); setRecording(recording === action.id ? null : action.id) }}>
                      <PopIcon name="plus" size={13} />
                    </button>
                    <button type="button" className="ghost tiny" aria-label={`Reset ${action.label}`}
                      title="Reset to preset" disabled={!custom}
                      onClick={() => { setBindings(action.id, presetBindings(keymap.preset, action.id)); setNotice(null) }}>
                      <PopIcon name="refresh" size={13} />
                    </button>
                  </span>
                  {notice?.id === action.id && <p className="keymap-notice" role="status">{notice.text}</p>}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {!groups.length && <p className="field-desc">No shortcuts match “{query}”.</p>}
    </div>
  )
}
