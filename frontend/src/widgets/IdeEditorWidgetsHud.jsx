import React, { useEffect, useMemo, useState } from 'react'
import {
  analyzeComplexity,
  cleanUnusedJavaImports,
  extractRegexNearLine,
  findUnusedJavaImports,
  suggestMethodOptimization
} from './widgetEngine.js'

/**
 * Compact spatial HUD rendered inside the active editor frame:
 * - #1 Big-O badge, #22 Unused Import cleanup, #7 Diff Lens, #15 Regex toggle
 * - #16 Borderless Definition Peek (Alt+Space)
 * - #7 Inline AI Ghost Diff Lens (Tab Apply / Esc)
 * - #15 Live Regex Lens
 */
export default function IdeEditorWidgetsHud({
  path,
  code,
  caretLine = 1,
  enabledWidgets = {},
  peekState,
  onClosePeek,
  onOpenPeekTab,
  inlinePanel,
  onSetInlinePanel,
  onApplyTextReplace,
  onReplaceCode,
  onAskAiOptimize,
  breadcrumbs = [],
  cornerActions = null
}) {
  const isJava = Boolean(path && path.endsWith('.java'))
  const complexity = useMemo(
    () => (isJava ? analyzeComplexity(code) : null),
    [isJava, code]
  )
  const ghostDiff = useMemo(() => suggestMethodOptimization(code), [code])
  const initialRegex = useMemo(() => extractRegexNearLine(code, caretLine), [code, caretLine])
  const unusedImports = useMemo(() => (isJava ? findUnusedJavaImports(code) : { unused: [], total: 0 }), [isJava, code])

  const [rxPattern, setRxPattern] = useState(initialRegex)
  const [rxSample, setRxSample] = useState('max=35 second=34')
  const [showPath, setShowPath] = useState(false)

  useEffect(() => {
    setRxPattern(initialRegex)
  }, [initialRegex])

  const regexOutput = useMemo(() => {
    try {
      const re = new RegExp(rxPattern, 'g')
      const hits = rxSample.match(re) || []
      return { ok: true, hits }
    } catch {
      return { ok: false, hits: [] }
    }
  }, [rxPattern, rxSample])

  if (!path) return null
  const showComplexity = Boolean(complexity && enabledWidgets.complexity !== false)
  const showLensBar = showComplexity || unusedImports.unused.length > 0 || Boolean(ghostDiff) || Boolean(inlinePanel) || breadcrumbs.length > 0 || Boolean(cornerActions)
  if (!showLensBar && !peekState && !inlinePanel) return null

  return (
    <div className="ide-editor-hud">
      {showLensBar && (
        <div className="ide-scope-bar" aria-label="Editor lenses">
          <div className="ide-scope-actions">
            {unusedImports.unused.length > 0 && (
              <button
                type="button"
                className="ide-lens-btn ide-unused-btn"
                onClick={() => onReplaceCode?.(cleanUnusedJavaImports(code))}
                title={`Remove unused imports: ${unusedImports.unused.map((u) => u.symbol).join(', ')} (#22)`}
              >
                Clean {unusedImports.unused.length} import{unusedImports.unused.length > 1 ? 's' : ''}
              </button>
            )}
            {ghostDiff && (
              <button
                type="button"
                className={`ide-lens-btn ${inlinePanel === 'diff' ? 'is-on' : ''}`}
                onClick={() => onSetInlinePanel?.(inlinePanel === 'diff' ? null : 'diff')}
                title="Preview inline optimization diff (#7)"
              >
                Diff Lens
              </button>
            )}
            <button
              type="button"
              className={`ide-lens-btn ${inlinePanel === 'regex' ? 'is-on' : ''}`}
              onClick={() => onSetInlinePanel?.(inlinePanel === 'regex' ? null : 'regex')}
              title="Live Regex Tester (#15)"
            >
              Regex
            </button>
            {breadcrumbs.length > 0 && (
              <>
                <button
                  type="button"
                  className={`ide-lens-btn ide-path-btn ${showPath ? 'is-on' : ''}`}
                  onClick={() => setShowPath((open) => !open)}
                  aria-pressed={showPath}
                  title={showPath ? 'Hide file path' : 'Show file path'}
                  aria-label={showPath ? 'Hide file path' : 'Show file path'}
                >
                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M1.75 4.25a1 1 0 0 1 1-1h3.3l1.35 1.5h5.85a1 1 0 0 1 1 1v6.25a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1V4.25Z" />
                  </svg>
                </button>
                {showPath && (
                  <nav className="ide-inline-breadcrumbs" aria-label="Code Breadcrumbs">
                    {breadcrumbs.map((crumb, idx) => (
                      <React.Fragment key={`${crumb.kind}:${crumb.label}:${idx}`}>
                        {idx > 0 && <span className="breadcrumb-sep" aria-hidden="true">›</span>}
                        <button type="button" className={`breadcrumb-item is-${crumb.kind}`} onClick={crumb.onClick} title={`Jump to ${crumb.label}`}>
                          {crumb.label}
                        </button>
                      </React.Fragment>
                    ))}
                  </nav>
                )}
              </>
            )}
          </div>
          {(showComplexity || cornerActions) && (
            <div className="ide-scope-right">
              {showComplexity && (
                <div className="ide-complexity-pills" title={complexity.note}>
                  <span className="ide-lens-badge is-time">{complexity.time} Time</span>
                  <span className="ide-lens-badge is-space">{complexity.space} Space</span>
                </div>
              )}
              {cornerActions}
            </div>
          )}
        </div>
      )}

      {/* #16 Borderless Definition Peek (Alt+Space) */}
      {peekState && (
        <section className="ide-inline-card ide-peek-card" aria-label="Definition Peek">
          <header className="ide-inline-card-head">
            <span>
              <strong>Peek:</strong> {peekState.path}{peekState.line ? `:${peekState.line}` : ''} ({peekState.symbol})
            </span>
            <div className="ide-inline-card-btns">
              <button
                type="button"
                className="ghost tiny"
                onClick={() => onOpenPeekTab?.(peekState)}
              >
                Open Tab
              </button>
              <button
                type="button"
                className="ghost tiny"
                onClick={onClosePeek}
                aria-label="Close Peek"
              >
                Esc
              </button>
            </div>
          </header>
          <pre className="ide-peek-pre">{peekState.snippet}</pre>
        </section>
      )}

      {/* #7 Inline AI Ghost Diff Lens */}
      {inlinePanel === 'diff' && ghostDiff && (
        <section className="ide-inline-card ide-diff-card" aria-label="Inline AI Ghost Diff">
          <header className="ide-inline-card-head">
            <span>{ghostDiff.title}</span>
            <div className="ide-inline-card-btns">
              <button
                type="button"
                className="primary tiny"
                onClick={() => {
                  onApplyTextReplace?.(ghostDiff.before, ghostDiff.after)
                  onSetInlinePanel?.(null)
                }}
              >
                Tab Apply
              </button>
              {onAskAiOptimize && (
                <button
                  type="button"
                  className="ghost tiny"
                  onClick={() => onAskAiOptimize(ghostDiff)}
                >
                  Ask AI
                </button>
              )}
              <button type="button" className="ghost tiny" onClick={() => onSetInlinePanel?.(null)}>Esc</button>
            </div>
          </header>
          <div className="ide-diff-lines">
            <div className="ide-diff-del">- {ghostDiff.before}</div>
            <div className="ide-diff-add">+ {ghostDiff.after}</div>
          </div>
        </section>
      )}

      {/* #15 Live Regex & Pattern Lens */}
      {inlinePanel === 'regex' && (
        <section className="ide-inline-card ide-regex-card" aria-label="Live Regex Lens">
          <header className="ide-inline-card-head">
            <span>Live Regex &amp; Pattern Lens</span>
            <button type="button" className="ghost tiny" onClick={() => onSetInlinePanel?.(null)}>Close</button>
          </header>
          <div className="ide-regex-row">
            <input
              type="text"
              value={rxPattern}
              onChange={(e) => setRxPattern(e.target.value)}
              aria-label="Regex pattern"
              placeholder="Regex..."
              className="ide-regex-pat"
            />
            <input
              type="text"
              value={rxSample}
              onChange={(e) => setRxSample(e.target.value)}
              aria-label="Sample input"
              placeholder="Sample input..."
              className="ide-regex-sample"
            />
            <span className={`ide-regex-status ${regexOutput.ok ? 'ok' : 'err'}`}>
              {regexOutput.ok
                ? (regexOutput.hits.length ? `${regexOutput.hits.length} hit(s): ${regexOutput.hits.join(', ')}` : '0 matches')
                : 'Invalid regex'}
            </span>
          </div>
        </section>
      )}
    </div>
  )
}
