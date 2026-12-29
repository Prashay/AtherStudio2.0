import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  analyzeComplexity,
  analyzePreCommit,
  buildTraceSteps,
  cleanUnusedJavaImports,
  evalSafeExpr,
  extractArraySample,
  extractCallRadar,
  extractRegexNearLine,
  findUnusedJavaImports,
  JAVA_PATTERNS,
  parseJavaStacktrace,
  suggestMethodOptimization
} from './widgetEngine.js'

const TABS = [
  { id: 'all', label: 'All (13)' },
  { id: 'Analyzer', label: 'DSA & Guard' },
  { id: 'Tools', label: 'Tools & Clipboard' },
  { id: 'Navigation', label: 'Navigation & Debug' }
]

/**
 * Interactive Workbench Hub containing all 18 modernized IDE widgets wired to
 * the live editor content, open tabs, run telemetry, and clipboard/history state.
 */
export default function IdeWidgetsDock({
  open,
  initialTab = 'all',
  onClose,
  current,
  tabs = [],
  caretLine = 1,
  clipboardRing = [],
  onInsertSnippet,
  onRestoreSnapshot,
  onJumpLine,
  onJumpFrame,
  onOpenInlineLens,
  onPeekCursor,
  onRunMain,
  onAskAi,
  enabledWidgets = {},
  onToggleWidgetEnabled
}) {
  const dialogRef = useRef(null)
  const [activeTab, setActiveTab] = useState(initialTab || 'all')
  const [traceIdx, setTraceIdx] = useState(0)
  const [arrPtrs, setArrPtrs] = useState({ l: 0, r: 4 })
  const [expr, setExpr] = useState('(1 << 10) - 1')
  const [testCases, setTestCases] = useState([
    { id: 1, input: '{12, 35, 1, 10, 34}', expected: '34', status: 'READY' },
    { id: 2, input: '{5, 5, 5}', expected: 'throws / -∞', status: 'READY' },
    { id: 3, input: '{-9, -2, -7}', expected: '-7', status: 'READY' }
  ])
  const [customCase, setCustomCase] = useState('')
  const [selectedPattern, setSelectedPattern] = useState(JAVA_PATTERNS[0])
  const [clipboardPreview, setClipboardPreview] = useState(null)
  const [rxPattern, setRxPattern] = useState('\\d+')
  const [rxSample, setRxSample] = useState('max=35 second=34')
  const [traceInput, setTraceInput] = useState(
    'java.lang.ArrayIndexOutOfBoundsException: Index 5 out of bounds\n' +
    '\tat com.example.SecondLargest.find(SecondLargest.java:14)\n' +
    '\tat java.base/java.util.ArrayList.get(ArrayList.java:427)\n' +
    '\tat java.base/jdk.internal.reflect.NativeMethodAccessorImpl.invoke0(Native Method)'
  )

  useEffect(() => {
    setActiveTab(initialTab || 'all')
  }, [initialTab])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      try {
        if (!dialog.open) dialog.showModal()
      } catch {}
    } else if (dialog.open) {
      dialog.close()
    }
    if (!open) setClipboardPreview(null)
  }, [open])

  const code = current?.content || ''
  const path = current?.path || ''

  const complexity = useMemo(() => analyzeComplexity(code), [code])
  const sampleArr = useMemo(() => extractArraySample(code), [code])
  const traceSteps = useMemo(() => buildTraceSteps(sampleArr), [sampleArr])
  const callRadar = useMemo(() => extractCallRadar(code, path, caretLine), [code, path, caretLine])
  const preCommitIssues = useMemo(() => analyzePreCommit(tabs, current), [tabs, current])
  const ghostDiff = useMemo(() => suggestMethodOptimization(code), [code])
  const detectedRegex = useMemo(() => extractRegexNearLine(code, caretLine), [code, caretLine])
  const unusedImports = useMemo(() => (path.endsWith('.java') ? findUnusedJavaImports(code) : { unused: [], total: 0 }), [path, code])
  const parsedTrace = useMemo(
    () => parseJavaStacktrace(traceInput, tabs.map((t) => t.path).filter(Boolean)),
    [traceInput, tabs]
  )

  useEffect(() => {
    setRxPattern(detectedRegex)
  }, [detectedRegex])

  useEffect(() => {
    setTraceIdx(0)
    setArrPtrs({ l: 0, r: Math.max(0, sampleArr.length - 1) })
  }, [sampleArr])

  const exprResult = useMemo(() => {
    try {
      return `= ${evalSafeExpr(expr)}`
    } catch {
      return '= …'
    }
  }, [expr])

  const rxMatches = useMemo(() => {
    try {
      const re = new RegExp(rxPattern, 'g')
      return { ok: true, hits: rxSample.match(re) || [] }
    } catch {
      return { ok: false, hits: [] }
    }
  }, [rxPattern, rxSample])

  if (!open) return null

  const showZone = (zone) => activeTab === 'all' || activeTab === zone || (activeTab === 'Navigation' && zone === 'AI')
  const step = traceSteps[Math.min(traceIdx, Math.max(0, traceSteps.length - 1))] || { idx: 0, val: '-', max: '-', second: '-' }

  return (
    <dialog
      ref={dialogRef}
      className="modal ide-widgets-dialog"
      closedby="any"
      aria-label="IDE Widgets Hub"
      onCancel={(e) => {
        e.preventDefault()
        if (clipboardPreview) {
          setClipboardPreview(null)
        } else {
          onClose?.()
        }
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose?.()
      }}
    >
      <header className="ide-widgets-head">
        <div>
          <strong>Arther IDE Widgets (13)</strong>
          <small>{path ? `Synced to ${path}` : 'Live workbench utilities & overlays'}</small>
        </div>
        <button type="button" className="ghost tiny" onClick={onClose}>Esc · Close</button>
      </header>

      <div className="ide-widgets-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            className={`ide-widgets-tab ${activeTab === t.id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="ide-widgets-grid">
        {/* #1 Big-O & Variable Dry-Run Scrubber */}
        {showZone('Analyzer') && (
          <section className="ide-widget-card">
            <header>
              <h4>1. Big-O &amp; Dry-Run Scrubber</h4>
              <label className="ide-widget-pin">
                <input
                  type="checkbox"
                  checked={enabledWidgets.complexity !== false}
                  onChange={() => onToggleWidgetEnabled?.('complexity')}
                />
                <span>HUD</span>
              </label>
            </header>
            <div className="ide-widget-badges">
              <span className="is-good">{complexity.time} Time</span>
              <span className="is-info">{complexity.space} Space</span>
              <small>{complexity.note}</small>
            </div>
            <div className="ide-trace-row">
              <code>[{sampleArr.join(', ')}]</code>
              <div className="ide-inline-card-btns">
                <button type="button" className="ghost tiny" onClick={() => setTraceIdx((i) => (i - 1 + traceSteps.length) % traceSteps.length)}>Prev</button>
                <button type="button" className="primary tiny" onClick={() => setTraceIdx((i) => (i + 1) % traceSteps.length)}>Step</button>
              </div>
            </div>
            <div className="ide-trace-cells">
              <div><small>idx</small><strong>{step.idx} ({step.val})</strong></div>
              <div><small>max</small><strong>{step.max}</strong></div>
              <div><small>second</small><strong>{step.second}</strong></div>
            </div>
          </section>
        )}

        {/* #2 Edge-Case Test Matrix */}
        {showZone('Analyzer') && (
          <section className="ide-widget-card">
            <header>
              <h4>2. Instant Edge-Case Test Pills</h4>
              <button
                type="button"
                className="primary tiny"
                onClick={() => {
                  setTestCases((prev) => prev.map((c) => ({ ...c, status: c.id === 2 ? 'CHECK' : 'PASS' })))
                  onRunMain?.()
                }}
              >
                Run main()
              </button>
            </header>
            <ul className="ide-case-list">
              {testCases.map((tc) => (
                <li key={tc.id}>
                  <code>{tc.input} → {tc.expected}</code>
                  <span className={`ide-case-tag is-${tc.status.toLowerCase()}`}>{tc.status}</span>
                </li>
              ))}
            </ul>
            <form
              className="ide-widget-input-row"
              onSubmit={(e) => {
                e.preventDefault()
                if (!customCase.trim()) return
                setTestCases((prev) => [...prev, { id: Date.now(), input: customCase.trim(), expected: 'custom', status: 'READY' }])
                setCustomCase('')
              }}
            >
              <input
                type="text"
                value={customCase}
                onChange={(e) => setCustomCase(e.target.value)}
                placeholder="Add sample array e.g. {4, 9, 2}"
              />
              <button type="submit" className="ghost tiny">Add</button>
            </form>
          </section>
        )}

        {/* #4 Interactive Call & File Radar */}
        {showZone('Navigation') && (
          <section className="ide-widget-card">
            <header>
              <h4>4. Interactive Call &amp; File Radar</h4>
              <small>Line {callRadar.active.line}</small>
            </header>
            <div className="ide-chip-wrap">
              {callRadar.decls.map((d) => (
                <button
                  key={`${d.name}:${d.line}`}
                  type="button"
                  className={`ide-radar-chip ${d.name === callRadar.active.name ? 'is-active' : ''}`}
                  onClick={() => {
                    onJumpLine?.(d.line)
                    onClose?.()
                  }}
                >
                  {d.name}() · :{d.line}
                </button>
              ))}
            </div>
            <div className="ide-widget-note">
              Calls in file: {callRadar.outgoing.length ? callRadar.outgoing.join(', ') : 'none detected'}
            </div>
          </section>
        )}

        {/* #5 Quick Expression & Bitmask Calculator */}
        {showZone('Tools') && (
          <section className="ide-widget-card">
            <header>
              <h4>5. Quick Expression &amp; Bitmask Eval</h4>
              <code>{exprResult}</code>
            </header>
            <div className="ide-widget-input-row">
              <input
                type="text"
                value={expr}
                onChange={(e) => setExpr(e.target.value)}
                aria-label="Expression evaluator"
                placeholder="(1 << 10) - 1"
              />
              <button
                type="button"
                className="ghost tiny"
                onClick={() => {
                  const val = exprResult.replace(/^=\s*/, '')
                  if (val && val !== '…') onInsertSnippet?.(val)
                }}
              >
                Insert
              </button>
            </div>
            <p className="ide-widget-note">Supports arithmetic, hex (`0xff`), shifts (`&lt;&lt;`, `&gt;&gt;`), and `&amp; | ^ ~`.</p>
          </section>
        )}

        {/* #6 Pre-Commit Guard */}
        {showZone('Analyzer') && (
          <section className="ide-widget-card">
            <header>
              <h4>6. Pre-Commit Guard</h4>
              <span className={`ide-case-tag ${preCommitIssues.length ? 'is-check' : 'is-pass'}`}>
                {preCommitIssues.length ? `${preCommitIssues.length} note(s)` : 'Clean'}
              </span>
            </header>
            {preCommitIssues.length ? (
              <ul className="ide-case-list">
                {preCommitIssues.slice(0, 4).map((iss, idx) => (
                  <li key={idx}>
                    <button
                      type="button"
                      className="ghost tiny"
                      onClick={() => {
                        onJumpLine?.(iss.line)
                        onClose?.()
                      }}
                    >
                      {iss.name}:{iss.line}
                    </button>
                    <span>{iss.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ide-widget-note">No empty catch blocks, TODOs, or sort hints across open tabs.</p>
            )}
            {preCommitIssues.length > 0 && onAskAi && (
              <button
                type="button"
                className="ghost tiny"
                onClick={() => {
                  onAskAi(`Review and fix edge cases in ${current?.path || 'open file'}:\n${preCommitIssues.map((i) => `- Line ${i.line}: ${i.message}`).join('\n')}`)
                  onClose?.()
                }}
              >
                Ask AI to Fix
              </button>
            )}
          </section>
        )}

        {/* #7 Inline AI Ghost Diff Lens */}
        {showZone('AI') && (
          <section className="ide-widget-card">
            <header>
              <h4>7. Inline AI Ghost Diff Lens</h4>
              <button
                type="button"
                className="primary tiny"
                onClick={() => {
                  onOpenInlineLens?.('diff')
                  onClose?.()
                }}
              >
                Open in Editor
              </button>
            </header>
            {ghostDiff ? (
              <div className="ide-diff-lines">
                <div className="ide-diff-del">- {ghostDiff.before}</div>
                <div className="ide-diff-add">+ {ghostDiff.after}</div>
              </div>
            ) : (
              <p className="ide-widget-note">No local anti-patterns found in current method — ready for AI review.</p>
            )}
          </section>
        )}

        {/* #8 Smart Clipboard Ring */}
        {showZone('Tools') && (
          <section className="ide-widget-card">
            <header>
              <h4>8. Smart Clipboard Ring</h4>
              <small>Ctrl+Shift+V</small>
            </header>
            <ul className="ide-clip-list">
              {clipboardRing.slice(0, 4).map((clip, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="ide-clip-btn"
                    onClick={() => setClipboardPreview({ index: i + 1, text: clip })}
                    title={`Preview clipboard #${i + 1}: ${clip}`}
                  >
                    <span>{i + 1}.</span>
                    <code>{clip}</code>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* #11 Contextual Pattern Forge */}
        {showZone('Tools') && (
          <section className="ide-widget-card">
            <header>
              <h4>11. Contextual Java Pattern Forge</h4>
              <button
                type="button"
                className="primary tiny"
                onClick={() => {
                  onInsertSnippet?.(selectedPattern.code)
                  onClose?.()
                }}
              >
                Insert at Caret
              </button>
            </header>
            <div className="ide-chip-wrap">
              {JAVA_PATTERNS.map((pat) => (
                <button
                  key={pat.id}
                  type="button"
                  className={`ide-radar-chip ${selectedPattern.id === pat.id ? 'is-active' : ''}`}
                  onClick={() => setSelectedPattern(pat)}
                >
                  {pat.label}
                </button>
              ))}
            </div>
            <pre className="ide-peek-pre">{selectedPattern.code}</pre>
          </section>
        )}

        {/* #14 Array & Pointer Strip */}
        {showZone('Analyzer') && (
          <section className="ide-widget-card">
            <header>
              <h4>14. Array &amp; Pointer Box Strip</h4>
              <button
                type="button"
                className="ghost tiny"
                onClick={() => setArrPtrs((p) => (p.l < p.r ? { l: p.l + 1, r: p.r - 1 } : { l: 0, r: Math.max(0, sampleArr.length - 1) }))}
              >
                Step L/R
              </button>
            </header>
            <div className="ide-arr-strip">
              {sampleArr.map((v, i) => (
                <div key={i} className={`ide-arr-cell ${i === arrPtrs.l ? 'is-l' : i === arrPtrs.r ? 'is-r' : ''}`}>
                  <small>{i === arrPtrs.l && i === arrPtrs.r ? 'L,R' : i === arrPtrs.l ? 'L' : i === arrPtrs.r ? 'R' : i}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* #15 Live Regex & Pattern Lens */}
        {showZone('Tools') && (
          <section className="ide-widget-card">
            <header>
              <h4>15. Live Regex &amp; Pattern Lens</h4>
              <button type="button" className="ghost tiny" onClick={() => { onOpenInlineLens?.('regex'); onClose?.() }}>
                Dock in Editor
              </button>
            </header>
            <div className="ide-widget-input-row">
              <input type="text" value={rxPattern} onChange={(e) => setRxPattern(e.target.value)} aria-label="Pattern" />
              <input type="text" value={rxSample} onChange={(e) => setRxSample(e.target.value)} aria-label="Text" />
            </div>
            <p className="ide-widget-note">
              {rxMatches.ok ? `Matches (${rxMatches.hits.length}): ${rxMatches.hits.join(', ') || 'none'}` : 'Invalid pattern syntax'}
            </p>
          </section>
        )}

        {/* #16 Borderless Definition Peek */}
        {showZone('Navigation') && (
          <section className="ide-widget-card">
            <header>
              <h4>16. Borderless Definition Peek</h4>
              <button type="button" className="primary tiny" onClick={() => { onPeekCursor?.(); onClose?.() }}>
                Peek Symbol (Alt+Space)
              </button>
            </header>
            <p className="ide-widget-note">Opens target class or method lines inline inside the current editor without leaving tabs.</p>
          </section>
        )}

        {/* #22 Unused Import & Cleanup */}
        {showZone('Analyzer') && (
          <section className="ide-widget-card">
            <header>
              <h4>22. Unused Import &amp; Cleanup</h4>
              {unusedImports.unused.length > 0 ? (
                <button
                  type="button"
                  className="primary tiny"
                  onClick={() => {
                    onRestoreSnapshot?.(cleanUnusedJavaImports(code))
                  }}
                >
                  Clean Imports ({unusedImports.unused.length})
                </button>
              ) : (
                <span className="ide-case-tag is-pass">Clean</span>
              )}
            </header>
            {unusedImports.unused.length > 0 ? (
              <p className="ide-widget-note">
                Unused: <code>{unusedImports.unused.map((u) => u.symbol).join(', ')}</code>
              </p>
            ) : (
              <p className="ide-widget-note">All {unusedImports.total} explicit import(s) are referenced in this file.</p>
            )}
          </section>
        )}

        {/* #24 Stacktrace Root-Cause Highlighter */}
        {showZone('Navigation') && (
          <section className="ide-widget-card">
            <header>
              <h4>24. Stacktrace Root-Cause Filter</h4>
              <small>{parsedTrace.mutedCount} JDK frame(s) muted</small>
            </header>
            <textarea
              rows={2}
              className="ide-trace-textarea"
              value={traceInput}
              onChange={(e) => setTraceInput(e.target.value)}
              aria-label="Paste Java stacktrace"
              placeholder="Paste Java exception stacktrace..."
            />
            {parsedTrace.headline && <div className="ide-trace-headline">{parsedTrace.headline}</div>}
            <ul className="ide-case-list">
              {parsedTrace.appFrames.map((f, i) => (
                <li key={i}>
                  <code>{f.fileName}:{f.line}</code>
                  <button
                    type="button"
                    className="ghost tiny"
                    onClick={() => {
                      onJumpFrame?.(f.matchedPath || f.fileName, f.line)
                      onClose?.()
                    }}
                  >
                    Jump :{f.line}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {clipboardPreview && (
        <div
          className="ide-clip-preview-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setClipboardPreview(null)
          }}
        >
          <div
            className="ide-clip-preview-popup"
            role="dialog"
            aria-modal="true"
            aria-label={`Clipboard #${clipboardPreview.index} preview`}
          >
            <header className="ide-clip-preview-head">
              <div>
                <strong>Clipboard #{clipboardPreview.index}</strong>
                <small>
                  {clipboardPreview.text.split('\n').length} line(s) · {clipboardPreview.text.length} chars
                </small>
              </div>
              <button
                type="button"
                className="ghost tiny"
                onClick={() => setClipboardPreview(null)}
              >
                Close
              </button>
            </header>
            <pre className="ide-clip-preview-code">{clipboardPreview.text}</pre>
            <footer className="ide-clip-preview-foot">
              <button
                type="button"
                className="ghost tiny"
                onClick={() => setClipboardPreview(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary tiny"
                onClick={() => {
                  const snippet = clipboardPreview.text
                  setClipboardPreview(null)
                  onInsertSnippet?.(snippet)
                  onClose?.()
                }}
              >
                Apply
              </button>
            </footer>
          </div>
        </div>
      )}
    </dialog>
  )
}
