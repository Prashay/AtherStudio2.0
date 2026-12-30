import { debuggerValues } from './debuggerValues.js'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import PopIcon from './PopupIcons.jsx'
import { javaHighlight, codeHighlight } from './javaHighlight.js'
import { getJavaHint } from './javaHints.js'
import { javaSnippet, javaMethodCompletion } from './javaSnippets.js'
import { getJavaCompletions, getJavaParameterInfo, getJavaQuickDoc } from './javaCompletions.js'
import {
  inspectEnclosingJavaClass,
  generateConstructor,
  generateGettersSetters,
  generateToString,
  generateEqualsHashCode,
  listOverridableMethods,
  generateOverrideMethods,
  extractVariable,
  extractConstant,
  extractMethod,
  optimizeJavaImports
} from './javaRefactor.js'
import { javaClassNameFix } from './javaClassNameFix.js'
import { javaVariableActions, makeJavaTypePackagePrivate, javaMethodActions, inferVariableType, getDefaultValueForType } from './javaQuickFixes.js'
import { javaDiagnosticTarget, javaParameterSuggestion, javaReferenceChange } from './javaDiagnosticTarget.js'
import { validateSyntax, formatJsonSource, formatYamlSource } from './syntaxValidation.js'
import { insertJavaImport, insertAllJavaImports, javaImportSuggestions, maskJavaNonCode } from './javaImports.js'
import { fetchBackendJdkDoc } from './jdkIndex.js'
import { KEYMAP_ACTIONS, actionForEvent, actionsForEvent, resolveKeymap, DEFAULT_KEYMAP, DOUBLE_ALT, createDoubleAltDetector } from './keymap.js'

export default function CodeEditor({
  path,
  value,
  onChange,
  fontSize,
  wordWrap,
  autocomplete = true,
  showLineNumbers = true,
  onToggleLineNumbers,
  onSave,
  saveAsDownload = false,
  jump,
  onNavigate,
  onFindUsages,
  onRecordHistory,
  onMatchingBraceChange,
  onCaretChange,
  onCopySnippet,
  onPeekSymbol,
  onUndo,
  onRedo,
  insertSnippetRequest,
  editorHud,
  applications = [],
  mainLine,
  onRunMain,
  onDebugMain,
  workspace,
  breakpointLines = [],
  debugLocation,
  onToggleBreakpoint,
  className = '',
  outline = [],
  externalFoldedLines,
  onExternalToggleFold,
  onValidationChange,
  onRenameFileToClass,
  onRenameSymbol,
  onRevealFolder,
  projectClasses = [],
  tabSize = 2,
  editorCommandRequest = null,
  keymap
}) {
  const bindings = useMemo(() => keymap || resolveKeymap(DEFAULT_KEYMAP), [keymap])
  const frame = useRef(null)
  const hintTimer = useRef(null)
  const pointerToken = useRef(null)
  const [hintTarget, setHintTarget] = useState(null)
  const [referenceDraft, setReferenceDraft] = useState(null)
  const [declarationDraft, setDeclarationDraft] = useState(null)
  const [showClassActions, setShowClassActions] = useState(false)
  const gutter = useRef(null)
  const diagnosticsGutter = useRef(null)
  const editor = useRef(null)
  const highlight = useRef(null)
  const searchInputRef = useRef(null)

  const [runMenu, setRunMenu] = useState(null)
  const [validation, setValidation] = useState(null)
  const [importLine, setImportLine] = useState(null)
  const [importAnchor, setImportAnchor] = useState(null)
  const [completionExplicit, setCompletionExplicit] = useState(false)
  const [completionDismissed, setCompletionDismissed] = useState(false)
  const [completionIndex, setCompletionIndex] = useState(0)
  const skipCompletionReset = useRef(false)
  const completionPopupRef = useRef(null)
  const [braceCaret, setBraceCaret] = useState(null)
  const [activeCaretLine, setActiveCaretLine] = useState(1)
  const [hoveredSymbol, setHoveredSymbol] = useState(null)
  const [isShiftDown, setIsShiftDown] = useState(false)
  const [isModifierDown, setIsModifierDown] = useState(false)
  const lastMouseCoords = useRef({ x: 0, y: 0 })
  const [formatStatus, setFormatStatus] = useState(null)
  const [javaChecking, setJavaChecking] = useState(false)
  const [javaCheckRequest, setJavaCheckRequest] = useState(null) // { path, at } set by the hammer button
  const latestSource = useRef(value)
  latestSource.current = value
  const doubleAltRef = useRef(null)
  if (!doubleAltRef.current) doubleAltRef.current = createDoubleAltDetector()
  // The format result note in the corner fades after a moment.
  useEffect(() => {
    if (!formatStatus?.message) return
    const timer = setTimeout(() => setFormatStatus(null), 2600)
    return () => clearTimeout(timer)
  }, [formatStatus])
  const [navHighlightLine, setNavHighlightLine] = useState(null)
  const [scrollTopPx, setScrollTopPx] = useState(0)
  const [paramInfoOpen, setParamInfoOpen] = useState(false)
  const [paramInfoDismissedKey, setParamInfoDismissedKey] = useState('')
  const [paramInfoAnchor, setParamInfoAnchor] = useState(null)
  const [quickDocData, setQuickDocData] = useState(null)
  const [quickDocAnchor, setQuickDocAnchor] = useState(null)
  const [generateModal, setGenerateModal] = useState(null)
  const lastCommandRef = useRef(0)

  useEffect(() => {
    setHintTarget(null)
    setReferenceDraft(null)
    setDeclarationDraft(null)
    setShowClassActions(false)
    setQuickDocData(null)
    pointerToken.current = null
    return () => clearTimeout(hintTimer.current)
  }, [path, value])

  // Local method folding state
  const [localFolds, setLocalFolds] = useState(new Set())
  const activeFolds = externalFoldedLines || localFolds

  const toggleFold = useCallback((startLine) => {
    if (onExternalToggleFold) {
      onExternalToggleFold(startLine)
    } else {
      setLocalFolds((prev) => {
        const next = new Set(prev)
        if (next.has(startLine)) next.delete(startLine)
        else next.add(startLine)
        return next
      })
    }
  }, [onExternalToggleFold])

  // In-file search state
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchMatchIndex, setSearchMatchIndex] = useState(0)
  const [searchCase, setSearchCase] = useState(false)

  const isJava = /\.java$/i.test(path)
  const ext = (path.match(/\.([^.]+)$/)?.[1] || '').toLowerCase()
  const isJson = ext === 'json'
  const isYaml = ext === 'yml' || ext === 'yaml'
  const isFormattable = isJava || isJson || isYaml
  const validatableExtensions = new Set([
    'json', 'yml', 'yaml', 'xml', 'html', 'htm', 'hbs', 'handlebars',
    'csv', 'tsv', 'md', 'markdown', 'config', 'properties', 'env',
    'ini', 'conf', 'py', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs'
  ])
  const isValidatable = isJava || validatableExtensions.has(ext)

  const javaBraces = useMemo(() => {
    const pairs = new Map()
    const blocks = []
    if (!isJava) return { pairs, blocks }
    const opening = { '{': [], '(': [] }
    const closing = { '}': '{', ')': '(' }
    let line = 1
    const code = maskJavaNonCode(value)
    for (let offset = 0; offset < code.length; offset++) {
      if (code[offset] === '\n') line++
      else if (opening[code[offset]]) opening[code[offset]].push({ offset, line })
      else if (opening[closing[code[offset]]]?.length) {
        const open = opening[closing[code[offset]]].pop()
        const close = { offset, line }
        pairs.set(open.offset, close)
        pairs.set(close.offset, open)
        if (open.line < line) {
          blocks.push({ startLine: open.line, endLine: line, openOffset: open.offset, closeOffset: offset,
            name: code[offset] === '}' ? 'block' : 'parentheses' })
        }
      }
    }
    return { pairs, blocks }
  }, [isJava, value])

  // Outline fold mapping
  const foldMap = useMemo(() => {
    const map = new Map()
    for (const item of outline || []) {
      if (item.canFold && item.endLine > item.startLine) {
        if (!map.has(item.startLine) || item.kind === 'method' || item.subKind === 'function') {
          map.set(item.startLine, item)
        }
      }
    }
    for (const block of javaBraces.blocks) {
      const item = map.get(block.startLine)
      if (!item || item.name === 'parentheses' || item.endLine === block.endLine && block.name !== 'parentheses') {
        map.set(block.startLine, { ...block, name: item?.name !== 'parentheses' && item?.name || block.name })
      }
    }
    return map
  }, [outline, javaBraces])

  // Compute visible lines and displayed content with method-level minimization
  const rawLines = useMemo(() => value.split('\n'), [value])

  const { visibleLines, displayedValue } = useMemo(() => {
    if (!activeFolds || activeFolds.size === 0) {
      const lines = rawLines.map((text, i) => ({
        realLine: i + 1,
        isFoldHeader: foldMap.has(i + 1),
        isFolded: false,
        foldInfo: foldMap.get(i + 1),
        text
      }))
      return { visibleLines: lines, displayedValue: value }
    }

    const hidden = new Set()
    for (const startLine of activeFolds) {
      const info = foldMap.get(startLine)
      if (info) {
        for (let l = info.startLine + 1; l <= info.endLine; l++) {
          hidden.add(l)
        }
      }
    }

    const visible = []
    const textPieces = []

    for (let i = 0; i < rawLines.length; i++) {
      const lineNum = i + 1
      if (hidden.has(lineNum)) continue

      const isFolded = activeFolds.has(lineNum)
      const foldInfo = foldMap.get(lineNum)
      let lineText = rawLines[i]

      if (isFolded && foldInfo) {
        const collapsedCount = foldInfo.endLine - foldInfo.startLine
        const summary = isJava ? '…' : ` /* ▾ ${collapsedCount} lines collapsed (${foldInfo.name || 'method'}) ▾ */`
        if (Number.isInteger(foldInfo.openOffset)) {
          const lineStart = value.lastIndexOf('\n', foldInfo.openOffset) + 1
          const tailEnd = value.indexOf('\n', foldInfo.closeOffset)
          lineText = lineText.slice(0, foldInfo.openOffset - lineStart + 1) +
            summary + value.slice(foldInfo.closeOffset, tailEnd < 0 ? undefined : tailEnd)
        } else if (lineText.includes('{')) {
          const bIdx = lineText.indexOf('{')
          lineText = lineText.slice(0, bIdx + 1) + summary + ' }'
        } else if (lineText.includes(':')) {
          const cIdx = lineText.indexOf(':')
          lineText = lineText.slice(0, cIdx + 1) + summary
        } else {
          lineText = lineText + summary
        }
      }

      visible.push({
        realLine: lineNum,
        isFoldHeader: Boolean(foldInfo),
        isFolded,
        foldInfo,
        text: lineText
      })
      textPieces.push(lineText)
    }

    return {
      visibleLines: visible,
      displayedValue: textPieces.join('\n')
    }
  }, [rawLines, value, activeFolds, foldMap, isJava])

  const rawHighlighted = useMemo(() => codeHighlight(path, value.replace(/\r\n?/g, '\n')), [path, value])
  const highlighted = useMemo(() => {
    if (!rawHighlighted) return null
    if (!activeFolds || activeFolds.size === 0) return rawHighlighted
    return visibleLines.map((lineData) => (
      lineData.isFolded
        ? (codeHighlight(path, lineData.text)?.[0] || [{ text: lineData.text, kind: 'plain' }])
        : (rawHighlighted[lineData.realLine - 1] || [])
    ))
  }, [rawHighlighted, activeFolds, visibleLines, path])
  const result = validation?.path === path && validation.source === value ? validation : null
  const diagnostics = result?.diagnostics || []
  const problemCount = diagnostics.length
  const hasErrors = diagnostics.some(({ severity }) => severity === 'error')
  // Java: after an edit the last compiler result no longer matches the code, so it shows as "not checked".
  const javaStale = isJava && !javaChecking && !result
  const diagnosticStatus = javaStale ? 'stale'
    : !result ? 'pending'
    : hasErrors ? 'error'
    : result.error || problemCount > 0 ? 'warning'
    : 'success'
  const diagnosticLabel = javaStale
    ? validation?.path === path ? 'Not checked since your last edit' : 'Not checked yet'
    : !result ? `Checking ${ext.toUpperCase() || 'syntax'}`
    : result.error ? 'Validation unavailable'
    : problemCount ? `${problemCount} ${isJava ? 'compiler' : 'syntax'} ${problemCount === 1 ? 'diagnostic' : 'diagnostics'}`
    : `No ${isJava ? 'compiler' : 'syntax'} errors`

  const byLine = new Map()
  for (const item of diagnostics) {
    if (typeof item.line === 'number' && item.line > 0) {
      if (!byLine.has(item.line)) byLine.set(item.line, [])
      byLine.get(item.line).push(item)
    }
  }
  const breakpoints = new Set(breakpointLines)

  useEffect(() => {
    if (!onValidationChange) return
    if (result) onValidationChange(path, hasErrors)
    // Unchecked Java code shows no error marks (file tree, tab) until the hammer is clicked.
    else if (javaStale) onValidationChange(path, false)
  }, [path, result, hasErrors, javaStale, onValidationChange])

  // Validation hook — lightweight client validators run live while typing (non-Java files).
  useEffect(() => {
    if (!isValidatable) {
      setValidation(null)
      return
    }
    if (isJava) return
    const timer = setTimeout(() => {
      try {
        const localDiagnostics = validateSyntax(path, value)
        setValidation({ path, source: value, diagnostics: localDiagnostics })
      } catch {
        setValidation({ path, source: value, diagnostics: [] })
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [isValidatable, isJava, path, value])

  // Java compiler check — manual only. It never runs while typing or when a file opens; it runs only
  // when the compile (hammer) icon in the top-right corner is clicked for this file.
  useEffect(() => {
    if (!isValidatable || !isJava) return
    if (!javaCheckRequest || javaCheckRequest.path !== path) return
    const controller = new AbortController()
    setJavaChecking(true)
    const timer = setTimeout(async () => {
      const source = latestSource.current
      try {
        const response = await fetch('/api/java/validate', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file: path, source, workspace })
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Java validation is unavailable.')
        if (!controller.signal.aborted) setValidation({ path, source, workspace, diagnostics: data.diagnostics })
      } catch (error) {
        if (!controller.signal.aborted) {
          setValidation({
            path,
            source,
            workspace,
            error: error instanceof SyntaxError ? 'Java validation is unavailable.' : error.message
          })
        }
      } finally {
        if (!controller.signal.aborted) setJavaChecking(false)
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort(); setJavaChecking(false) }
  }, [isValidatable, isJava, path, workspace, javaCheckRequest])

  const syncScroll = (field) => {
    setScrollTopPx(field.scrollTop || 0)
    if (gutter.current) gutter.current.scrollTop = field.scrollTop
    if (diagnosticsGutter.current) diagnosticsGutter.current.scrollTop = field.scrollTop
    if (highlight.current) {
      highlight.current.style.right = `${field.offsetWidth - field.clientWidth}px`
      highlight.current.style.bottom = `${field.offsetHeight - field.clientHeight}px`
      highlight.current.scrollTop = field.scrollTop
      highlight.current.scrollLeft = field.scrollLeft
    }
  }

  const debugLine = debugLocation?.line
  const debugCondition = debugLine ? debuggerValues(debugLocation.variables, rawLines[debugLine - 1]).condition : undefined
  useEffect(() => {
    if (!debugLine || !editor.current || !highlight.current) return
    const row = highlight.current.querySelector('[data-source-line="' + debugLine + '"]')
    if (!row) return
    const field = editor.current
    const viewport = field.getBoundingClientRect()
    const top = row.getBoundingClientRect().top
    if (top < viewport.top + 12 || top > viewport.bottom - 30) {
      field.scrollTop += top - viewport.top - field.clientHeight / 3
      syncScroll(field)
    }
  }, [debugLine, visibleLines])

  // Jump to offset
  const jumpToOffset = useCallback((offset, len = 0) => {
    if (!editor.current) return
    const field = editor.current
    const line = field.value.slice(0, offset).split('\n').length
    field.focus()
    field.setSelectionRange(offset, offset + len)
    const lineHeight = parseFloat(getComputedStyle(field).lineHeight) || 20
    field.scrollTop = Math.max(0, (line - 3) * lineHeight)
    syncScroll(field)
    setActiveCaretLine(line)
    if (isJava) {
      const col = offset - field.value.lastIndexOf('\n', offset - 1) - 1
      setBraceCaret({ path, line, column: Math.max(0, col) })
    }

    // Smooth line flash highlight like IntelliJ / Eclipse
    setNavHighlightLine(line)
    setTimeout(() => {
      setNavHighlightLine((cur) => (cur === line ? null : cur))
    }, 1200)
  }, [path, isJava])

  // Navigate to symbol definition (intra-file or cross-file)
  const pushNavHistory = useCallback((targetOffset, targetLen = 0, targetPath = path, targetSymbol = null, fromOffset = null) => {
    if (targetPath && targetPath !== path && onNavigate) {
      onNavigate(targetPath, targetSymbol, targetOffset, { fromPath: path, fromOffset })
    } else {
      if (typeof fromOffset === 'number') onRecordHistory?.({ path, offset: fromOffset })
      jumpToOffset(targetOffset, targetLen)
    }
  }, [path, onNavigate, onRecordHistory, jumpToOffset])

  // Helper to extract identifier token at offset
  const getWordAtOffset = useCallback((text, offset) => {
    if (!text || offset < 0 || offset > text.length) return null
    const isWordChar = (c) => /[a-zA-Z0-9_$]/.test(c)
    let start = offset
    let end = offset

    if (start < text.length && !isWordChar(text[start]) && start > 0 && isWordChar(text[start - 1])) {
      start--
      end--
    }
    if (!isWordChar(text[start])) return null

    while (start > 0 && isWordChar(text[start - 1])) start--
    while (end < text.length && isWordChar(text[end])) end++

    const word = text.slice(start, end)
    return word ? { word, start, end } : null
  }, [])

  // Get symbol info from client coordinates directly and reliably without pointer-events issues
  const getSymbolAtCoords = useCallback((clientX, clientY) => {
    if (!editor.current || !value) return null

    // Method 1: Inspect highlight DOM lines directly
    if (highlight.current) {
      const rows = highlight.current.querySelectorAll('.java-source-line')
      if (rows && rows.length > 0) {
        let targetRow = null
        for (let i = 0; i < rows.length; i++) {
          const rect = rows[i].getBoundingClientRect()
          if (clientY >= rect.top - 2 && clientY <= rect.bottom + 2) {
            targetRow = rows[i]
            break
          }
        }

        if (targetRow) {
          const line = Number(targetRow.dataset.sourceLine)
          if (line && line >= 1) {
            const lineText = rawLines[line - 1] || ''
            const lineStartOffset = rawLines.slice(0, line - 1).reduce((sum, r) => sum + r.length + 1, 0)

            // Look for matching token span inside targetRow
            const spans = targetRow.querySelectorAll('span')
            let matchedSpan = null
            for (let j = 0; j < spans.length; j++) {
              const sRect = spans[j].getBoundingClientRect()
              if (clientX >= sRect.left - 2 && clientX <= sRect.right + 2) {
                matchedSpan = spans[j]
                break
              }
            }

            if (matchedSpan && /[\w$]+/.test(matchedSpan.textContent)) {
              const word = (matchedSpan.dataset.token || matchedSpan.textContent).trim()
              const col = matchedSpan.dataset.col !== undefined ? Number(matchedSpan.dataset.col) : -1
              if (col >= 0) {
                return {
                  word,
                  offset: lineStartOffset + col,
                  line,
                  column: col + 1
                }
              }
              const tokens = [...lineText.matchAll(/[\w$]+/g)]
              const token = tokens.find((t) => t[0] === word)
              if (token) {
                return {
                  word: token[0],
                  offset: lineStartOffset + token.index,
                  line,
                  column: token.index + 1
                }
              }
            }

            // Fallback within row if span not directly hit
            const rowRect = targetRow.getBoundingClientRect()
            const sampleWidth = 8.4
            const approxCol = Math.max(0, Math.floor((clientX - rowRect.left) / sampleWidth))
            const tokens = [...lineText.matchAll(/[\w$]+/g)]
            const token = tokens.find((item) => approxCol >= item.index - 1 && approxCol <= item.index + item[0].length + 1)
            if (token) {
              return {
                word: token[0],
                offset: lineStartOffset + token.index,
                line,
                column: token.index + 1
              }
            }
          }
        }
      }
    }

    // Method 2: Fallback using line-height and char estimation on textarea
    const edRect = editor.current.getBoundingClientRect()
    if (clientX >= edRect.left && clientX <= edRect.right && clientY >= edRect.top && clientY <= edRect.bottom) {
      const computed = window.getComputedStyle(editor.current)
      const paddingTop = parseFloat(computed.paddingTop) || 0
      const paddingLeft = parseFloat(computed.paddingLeft) || 0
      const lineHeight = parseFloat(computed.lineHeight) || 21
      const charWidth = 8.4
      const relY = clientY - edRect.top + editor.current.scrollTop - paddingTop
      const lineIdx = Math.max(0, Math.min(rawLines.length - 1, Math.floor(relY / lineHeight)))
      const line = lineIdx + 1
      const lineText = rawLines[lineIdx] || ''
      const lineStartOffset = rawLines.slice(0, lineIdx).reduce((sum, r) => sum + r.length + 1, 0)
      const relX = clientX - edRect.left + editor.current.scrollLeft - paddingLeft
      const approxCol = Math.max(0, Math.floor(relX / charWidth))
      const tokens = [...lineText.matchAll(/[\w$]+/g)]
      const token = tokens.find((item) => approxCol >= item.index - 1 && approxCol <= item.index + item[0].length + 1)
      if (token) {
        return {
          word: token[0],
          offset: lineStartOffset + token.index,
          line,
          column: token.index + 1
        }
      }
    }

    return null
  }, [value, rawLines])

  // Precision symbol analyzer: distinguishes definitions from usages, resolves receiver types and classes
  const analyzeSymbol = useCallback((text, word, clickOffset = 0) => {
    if (!word || !text) return { defs: [], usages: [], isAtDefinition: false, primaryDef: null, receiverClass: null, isClass: false }
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const escaped = escapeRegex(word)

    // Keywords across Java / JS / TS / Python that should never be navigated
    const KEYWORDS = new Set([
      'abstract', 'assert', 'async', 'await', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
      'const', 'continue', 'def', 'default', 'delete', 'do', 'double', 'elif', 'else', 'enum', 'except',
      'export', 'extends', 'false', 'final', 'finally', 'float', 'for', 'from', 'function', 'goto', 'if',
      'implements', 'import', 'in', 'instanceof', 'int', 'interface', 'lambda', 'let', 'long', 'native',
      'new', 'none', 'None', 'null', 'package', 'pass', 'permits', 'private', 'protected', 'public',
      'raise', 'record', 'return', 'sealed', 'self', 'short', 'static', 'strictfp', 'super', 'switch',
      'synchronized', 'this', 'throw', 'throws', 'transient', 'true', 'True', 'False', 'try', 'typeof',
      'undefined', 'var', 'void', 'volatile', 'while', 'with', 'yield', 'non-sealed'
    ])
    if (KEYWORDS.has(word)) {
      return { defs: [], usages: [], isAtDefinition: false, primaryDef: null, receiverClass: null, importedClassPath: null, isClass: false }
    }

    const NON_TYPE_TOKENS = new Set([
      'await', 'break', 'case', 'catch', 'class', 'continue', 'def', 'default', 'delete', 'do',
      'else', 'enum', 'extends', 'for', 'from', 'function', 'goto', 'if', 'implements', 'import',
      'in', 'instanceof', 'interface', 'lambda', 'new', 'package', 'pass', 'raise', 'record',
      'return', 'switch', 'throw', 'throws', 'try', 'typeof', 'while', 'with', 'yield'
    ])

    // 1. Check class/interface/enum/record/method/function declarations
    const declRegex = /(?:@[\w$]+(?:\([^)]*\))?\s+)*(?:(?:export\s+(?:default\s+)?|async\s+|public|protected|private|static|final|abstract|synchronized|default|native|strictfp|sealed)\s+)*(?:(class|interface|enum|record)\s+([\w$]+)|function\s+([\w$]+)\s*\(|def\s+([\w$]+)\s*\(|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|(?:<[\w$,\s?]+>\s+)?([\w$.<>?,[\] ]+?)\s+([\w$]+)\s*\(([^;{}()]*)\)\s*(?:throws\s+[^;{}]+)?(?:\{|;))/g
    const defs = []
    let m
    while ((m = declRegex.exec(text)) !== null) {
      const name = m[2] || m[3] || m[4] || m[5] || m[7]
      if (name === word) {
        if (m[7]) {
          const retTokens = (m[6] || '').trim().split(/\s+/).filter(Boolean)
          if (retTokens.some((tok) => NON_TYPE_TOKENS.has(tok))) continue
          const lineStartIdx = text.lastIndexOf('\n', m.index) + 1
          const linePrefix = text.slice(lineStartIdx, m.index)
          if (/[=(.]/.test(linePrefix)) continue
        }
        const fullMatch = m[0]
        const wordIdx = fullMatch.lastIndexOf(name)
        const offset = m.index + (wordIdx >= 0 ? wordIdx : 0)
        defs.push({
          name,
          offset,
          line: text.slice(0, offset).split('\n').length,
          signature: fullMatch.replace(/\{.*$/, '').trim(),
          kind: m[2] ? m[1] : 'method'
        })
      }
    }

    // 2. Cross-reference outline items
    for (const item of outline) {
      if ((item.name === word || item.method === word) && !defs.some((d) => Math.abs(d.offset - item.offset) < 50)) {
        const snippet = text.slice(Math.max(0, item.offset - 40), item.offset + 120)
        const tokenIdx = snippet.indexOf(word)
        const offset = tokenIdx >= 0 ? Math.max(0, item.offset - 40) + tokenIdx : item.offset
        defs.push({
          name: word,
          offset,
          line: item.line || item.startLine,
          signature: item.label || item.detail || word,
          kind: item.kind || 'method'
        })
      }
    }

    // 3. Check variable / field / parameter declarations
    const varDeclRegex = /(?:(?:public|protected|private|static|final)\s+)?([\w$.<>\[\]]+)\s+([\w$]+)\s*(?:=|;|,|\)|:)/g
    let vm
    while ((vm = varDeclRegex.exec(text)) !== null) {
      const varType = vm[1]
      const varName = vm[2]
      if (NON_TYPE_TOKENS.has(varType)) continue
      if (varName === word) {
        const wordIdx = vm[0].indexOf(varName)
        const offset = vm.index + (wordIdx >= 0 ? wordIdx : 0)
        if (!defs.some((d) => Math.abs(d.offset - offset) < 5)) {
          defs.push({
            name: varName,
            offset,
            line: text.slice(0, offset).split('\n').length,
            signature: vm[0].replace(/[;=,].*$/, '').trim(),
            kind: 'variable'
          })
        }
      }
    }

    // 4. Find all occurrences in text
    const occRegex = new RegExp('\\b' + escaped + '\\b', 'g')
    const allOccs = []
    let occ
    while ((occ = occRegex.exec(text)) !== null) {
      allOccs.push({
        offset: occ.index,
        line: text.slice(0, occ.index).split('\n').length
      })
    }

    // Usages are occurrences that are not definitions
    const isDefOffset = (pos) => defs.some((d) => Math.abs(d.offset - pos) <= word.length)
    const usages = allOccs.filter((o) => !isDefOffset(o.offset))

    // Is the clicked offset at the definition token itself?
    const matchedDef = defs.find((d) => Math.abs(d.offset - clickOffset) <= word.length)
    const isAtDefinition = Boolean(matchedDef)

    // Select the best primary definition
    let primaryDef = matchedDef
    if (!primaryDef && defs.length > 0) {
      const preceding = defs.filter((d) => d.offset <= clickOffset)
      primaryDef = preceding.length > 0 ? preceding[preceding.length - 1] : defs[0]
    }

    // 5. If no local definition found, check if word is invoked on an object / receiver:
    // e.g. productHandler.createProduct(...) -> receiver is productHandler
    let receiverClass = null
    const safeOffset = clickOffset > 0 ? clickOffset : (allOccs[0]?.offset ?? 0)
    const prefixText = text.slice(Math.max(0, safeOffset - 120), safeOffset)
    const receiverMatch = /([\w$]+)\s*\.\s*$/.exec(prefixText)
    if (receiverMatch) {
      const receiverVar = receiverMatch[1]
      if (/^[A-Z]/.test(receiverVar)) {
        receiverClass = receiverVar
      } else {
        const varTypeRegex = new RegExp(
          `(?:(?:private|protected|public|static|final)\\s+)*([A-Z][\\w$]*)(?:<[^>]+>)?\\s+${receiverVar}\\b`
        )
        const varTypeMatch = varTypeRegex.exec(text)
        if (varTypeMatch) {
          receiverClass = varTypeMatch[1]
        }
      }
    }

    const isClass = /^[A-Z][\w$]*$/.test(word)

    // 6. Check explicit Java import path for class or receiverClass
    let importedClassPath = null
    const importTarget = receiverClass || (isClass ? word : null)
    if (importTarget) {
      const impRegex = new RegExp(`^\\s*import\\s+([\\w.]+\\.${escapeRegex(importTarget)})\\s*;`, 'm')
      const impMatch = impRegex.exec(text)
      if (impMatch) importedClassPath = impMatch[1].replace(/\./g, '/') + '.java'
    }

    return {
      defs,
      usages,
      isAtDefinition,
      primaryDef,
      receiverClass,
      importedClassPath,
      isClass
    }
  }, [outline])

  // Go to Definition or Usage on Shift+Click, Ctrl+Click, or F12 / Ctrl+B
  const jumpToDefinitionOrUsage = useCallback((word, clickOffset) => {
    if (!word || !editor.current) return false
    const text = value
    const len = word.length
    const { defs, usages, isAtDefinition, primaryDef, receiverClass, importedClassPath, isClass } = analyzeSymbol(text, word, clickOffset)

    if (isAtDefinition) {
      // User is at a class/method/symbol definition -> search same-file & cross-file usages!
      if (onFindUsages) {
        void onFindUsages(word, {
          path,
          value: text,
          offset: clickOffset,
          kind: primaryDef?.kind,
          signature: primaryDef?.signature,
          preferSingleJump: true
        })
        return true
      }
      if (usages.length > 0) {
        const next = usages.find((u) => u.offset > clickOffset + 10) ?? usages[0]
        pushNavHistory(next.offset, len, path, null, clickOffset)
        return true
      }
      return false
    }

    if (primaryDef) {
      // User is at a method call, variable use, or local class -> jump to its definition!
      pushNavHistory(primaryDef.offset, len, path, null, clickOffset)
      return true
    }

    // Cross-file navigation:
    // 1) Method call on a resolved receiver object: e.g. productHandler.createProduct(...)
    if (receiverClass && onNavigate) {
      pushNavHistory(0, len, importedClassPath || (receiverClass + '.java'), word, clickOffset)
      return true
    }

    // 2) Class name: e.g. ProductHandler, ProductResponse
    if (isClass && onNavigate) {
      pushNavHistory(0, len, importedClassPath || (word + '.java'), word, clickOffset)
      return true
    }

    // 3) Cross-file method or symbol search
    if (onNavigate) {
      pushNavHistory(0, len, null, word, clickOffset)
      return true
    }

    return false
  }, [value, path, pushNavHistory, onNavigate, onFindUsages, analyzeSymbol])

  // Find definition info and usages for Shift/hover tooltip
  const findSymbolInfo = useCallback((word, clickOffset) => {
    if (!word || !value) return null
    const { defs, usages, isAtDefinition, primaryDef, receiverClass, isClass } = analyzeSymbol(value, word, clickOffset)
    if (!primaryDef && !receiverClass && !isClass && usages.length === 0) return null

    const fileName = path ? path.split(/[/\\]/).pop() : 'current file'
    const projectName = workspace ? workspace.split(/[/\\]/).pop() : fileName.replace(/\.java$/, '')

    // Extract package and class for IntelliJ header
    const pkgMatch = /^\s*package\s+([\w.]+)\s*;/m.exec(value)
    const pkg = pkgMatch ? pkgMatch[1] : ''
    const clsMatch = /^\s*(?:public\s+|protected\s+|private\s+|abstract\s+|final\s+)*class\s+([\w$]+)/m.exec(value)
    const cls = clsMatch ? clsMatch[1] : fileName.replace(/\.java$/, '')
    const qualifiedClass = pkg ? `${pkg}.${cls}` : cls

    if (primaryDef) {
      return {
        word,
        kind: primaryDef.kind,
        signature: primaryDef.signature,
        defLine: primaryDef.line,
        fileName,
        projectName,
        qualifiedClass,
        isDefinition: isAtDefinition,
        targetOffset: isAtDefinition ? (usages[0]?.offset ?? primaryDef.offset) : primaryDef.offset,
        usageCount: usages.length,
        usageLines: usages.map((u) => u.line)
      }
    }

    // Cross-file receiver method or class
    const targetClassName = receiverClass || (isClass ? word : null)
    if (targetClassName) {
      const app = applications.find(
        (a) => a.path.endsWith('/' + targetClassName + '.java') || (a.className && a.className.endsWith('.' + targetClassName))
      )
      const qClass = app?.className || (pkg ? `${pkg}.${targetClassName}` : targetClassName)
      const isMethodCall = Boolean(receiverClass)
      return {
        word,
        kind: isMethodCall ? 'method' : 'class',
        signature: isMethodCall ? `public ${targetClassName} ${word}(...)` : `public class ${targetClassName}`,
        defLine: 1,
        fileName: `${targetClassName}.java`,
        projectName: app?.className ? app.className.split('.').slice(0, -1).join('.') : projectName,
        qualifiedClass: qClass,
        targetPath: app?.path || `${targetClassName}.java`,
        targetOffset: 0,
        isDefinition: false,
        usageCount: 0,
        usageLines: []
      }
    }

    return null
  }, [value, path, applications, workspace, analyzeSymbol])

  const lastJumpRef = useRef(null)
  useEffect(() => {
    if (!jump || jump?.path !== path || !editor.current) return
    if (lastJumpRef.current === jump) return
    lastJumpRef.current = jump
    if (jump?.unfold && (activeFolds?.size ?? activeFolds?.length)) {
      activeFolds.forEach(toggleFold)
    }
    if (typeof jump.line === 'number' && jump.line >= 1) {
      const lines = value.split('\n')
      const lineIdx = Math.min(jump.line - 1, Math.max(0, lines.length - 1))
      const lineStart = lines.slice(0, lineIdx).reduce((sum, r) => sum + r.length + 1, 0)
      if (jump.symbol) {
        const lineText = lines[lineIdx] || ''
        const esc = jump.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const m = new RegExp(`\\b${esc}\\b`).exec(lineText)
        if (m) {
          jumpToOffset(lineStart + m.index, jump.symbol.length)
          return
        }
      }
      jumpToOffset(lineStart, 0)
      return
    }
    if (jump.symbol) {
      const esc = jump.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      // Priority 1: Match declaration in the file
      const declRegex = new RegExp(
        `(?:(?:export\\s+(?:default\\s+)?|async\\s+|public|protected|private|static|final|abstract|synchronized)\\s+)*(?:(?:class|interface|enum|record|function|def)\\s+|[\\w$.<>\\[\\]]+\\s+)${esc}\\b`
      )
      const declMatch = declRegex.exec(value)
      if (declMatch) {
        const symIdx = declMatch.index + declMatch[0].lastIndexOf(jump.symbol)
        jumpToOffset(symIdx, jump.symbol.length)
        return
      }
      const idx = value.search(new RegExp(`\\b${esc}\\b`))
      if (idx >= 0) {
        jumpToOffset(idx, jump.symbol.length)
        return
      }
    }
    if (typeof jump.offset === 'number') {
      const selLen = typeof jump.selEnd === 'number' && jump.selEnd > jump.offset ? jump.selEnd - jump.offset : 0
      jumpToOffset(jump.offset, selLen)
    }
  }, [jump, path, value, jumpToOffset])

  useEffect(() => {
    const field = editor.current
    if (!field) return
    const align = () => {
      syncScroll(field)
      if (wordWrap && isJava && gutter.current && highlight.current) {
        for (const rail of [gutter.current, diagnosticsGutter.current]) {
          Array.from(rail?.children || []).forEach((row, index) => {
            row.style.height = `${highlight.current.children[index]?.getBoundingClientRect().height || 0}px`
          })
        }
      }
    }
    const observer = new ResizeObserver(align)
    observer.observe(field)
    align()
    return () => observer.disconnect()
  }, [isJava, displayedValue, wordWrap, fontSize])

  // In-file search matches calculation
  const searchMatches = useMemo(() => {
    if (!searchQuery) return []
    const matches = []
    const target = searchCase ? value : value.toLowerCase()
    const query = searchCase ? searchQuery : searchQuery.toLowerCase()
    let pos = 0
    while ((pos = target.indexOf(query, pos)) !== -1) {
      matches.push({ start: pos, end: pos + query.length })
      pos += query.length || 1
    }
    return matches
  }, [value, searchQuery, searchCase])

  // Jump to current match
  useEffect(() => {
    if (!searchOpen || !searchMatches.length) return
    const safeIdx = Math.max(0, Math.min(searchMatchIndex, searchMatches.length - 1))
    const match = searchMatches[safeIdx]
    if (match) {
      jumpToOffset(match.start, match.end - match.start)
    }
  }, [searchOpen, searchMatches, searchMatchIndex, jumpToOffset])

  const openSearch = useCallback(() => {
    setSearchOpen(true)
    const field = editor.current
    if (field) {
      const selectedText = field.value.slice(field.selectionStart, field.selectionEnd).trim()
      if (selectedText && !selectedText.includes('\n')) {
        setSearchQuery(selectedText)
      }
    }
    setTimeout(() => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }, 50)
  }, [])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    editor.current?.focus()
  }, [])

  const nextMatch = useCallback(() => {
    if (!searchMatches.length) return
    setSearchMatchIndex((prev) => (prev + 1) % searchMatches.length)
  }, [searchMatches.length])

  const prevMatch = useCallback(() => {
    if (!searchMatches.length) return
    setSearchMatchIndex((prev) => (prev - 1 + searchMatches.length) % searchMatches.length)
  }, [searchMatches.length])

  // "Find in file" shortcut (keymap, default Ctrl+F) works anywhere while this editor is shown
  useEffect(() => {
    const handleFindKey = (e) => {
      if (actionForEvent(e, bindings, 'editor') === 'findInFile') {
        e.preventDefault()
        e.stopPropagation()
        openSearch()
      }
    }
    window.addEventListener('keydown', handleFindKey, true)
    return () => window.removeEventListener('keydown', handleFindKey, true)
  }, [openSearch, bindings])

  // Track modifier keys for IntelliJ Ctrl+hover and Shift+hover hyperlinks
  useEffect(() => {
    const handleModDown = (e) => {
      if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Meta') {
        setIsModifierDown(true)
        if (e.key === 'Shift') setIsShiftDown(true)
      }
    }
    const handleModUp = (e) => {
      if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Meta') {
        const stillDown = e.ctrlKey || e.shiftKey || e.metaKey
        setIsModifierDown(stillDown)
        if (!e.shiftKey) setIsShiftDown(false)
        if (!stillDown) {
          setHoveredSymbol(null)
        }
      }
    }
    window.addEventListener('keydown', handleModDown)
    window.addEventListener('keyup', handleModUp)
    return () => {
      window.removeEventListener('keydown', handleModDown)
      window.removeEventListener('keyup', handleModUp)
    }
  }, [])

  const importSuggestions = useMemo(() => isJava && importLine?.path === path
    ? javaImportSuggestions(value, importLine.line) : [], [isJava, importLine, path, value])

  const updateImportLine = (field, afterEdit = false) => {
    const index = field.value.slice(0, field.selectionStart).split('\n').length - 1
    const line = afterEdit ? index + 1 : visibleLines[index]?.realLine
    const lineNum = line || index + 1
    const column = field.selectionStart - field.value.lastIndexOf('\n', field.selectionStart - 1) - 1
    if (line) setActiveCaretLine(line)
    if (onCaretChange) {
      const sym = getWordAtOffset(field.value, field.selectionStart)
      onCaretChange({
        path,
        line: lineNum,
        column: column + 1,
        selectionLength: Math.abs((field.selectionEnd || 0) - (field.selectionStart || 0)),
        offset: field.selectionStart,
        word: sym?.word || ''
      })
    }
    setQuickDocData(null)
    if (!isJava) return
    setImportLine({ path, line, column })
    setBraceCaret(!afterEdit && visibleLines[index]?.isFolded ? null : { path, line, column })
    if (skipCompletionReset.current) {
      skipCompletionReset.current = false
    } else {
      setCompletionDismissed(false)
      if (!afterEdit) setCompletionExplicit(false)
    }
  }

  const currentImport = useMemo(() => {
    if (!importSuggestions.length || !importLine) return null
    const line = maskJavaNonCode(value).split('\n')[importLine.line - 1] || ''
    const tokens = [...line.matchAll(/[\w$]+/g)]
    const candidate = importSuggestions.flatMap((qualified) => {
      const simple = qualified.split('.').at(-1)
      return tokens.filter((token) => token[0] === simple &&
        !line.slice(0, token.index).trimEnd().endsWith('.'))
        .map((token) => ({ qualified, offset: token.index,
          distance: Math.max(token.index - importLine.column, importLine.column - token.index - simple.length, 0) }))
    })
    return candidate.sort((a, b) => a.distance - b.distance)[0] || null
  }, [importLine, importSuggestions, value])

  const snippet = useMemo(() => isJava && importLine?.path === path
    ? javaSnippet(value, importLine.line, importLine.column) || (!autocomplete ? javaMethodCompletion(path, value, importLine.line, importLine.column) : null)
    : null, [autocomplete, isJava, importLine, path, value])
  const classFixForLine = useCallback((line) => {
    if (!isJava) return null
    const diagnostic = result?.diagnostics?.find((item) => item.line === line &&
      item.message.includes('should be declared in a file named '))
    return javaClassNameFix(path, value, line, diagnostic)
  }, [isJava, path, result, value])
  const classFix = useMemo(() => importLine?.path === path ? classFixForLine(importLine.line) : null,
    [classFixForLine, importLine, path])
  const packagePrivate = classFix && makeJavaTypePackagePrivate(value, importLine.line, classFix)
  const methodFix = useMemo(() => {
    if (!isJava || importLine?.path !== path) return null
    const line = importLine.line
    const diagnostic = result?.diagnostics?.find((item) => item.line === line && item.methodSuggestions?.length)
    if (!diagnostic) return null
    const target = javaDiagnosticTarget(rawLines[line - 1], diagnostic)
    if (!target || importLine.column < target.start || importLine.column > target.end + 1) return null
    const suggestion = diagnostic.methodSuggestions[0]
    const change = javaReferenceChange(value, rawLines, line, target, suggestion.name)
    return change && { ...change, offset: target.start, label: 'Change to ' + suggestion.name + '()', preview: target.text + ' → ' + suggestion.name }
  }, [isJava, importLine, path, result, rawLines, value])
  const sourceAction = snippet || classFix || methodFix
  const completionResult = useMemo(() => {
    if (!autocomplete || !isJava || completionDismissed || sourceAction || importLine?.path !== path) return null
    return getJavaCompletions(path, value, importLine.line, importLine.column, {
      explicit: completionExplicit,
      projectClasses
    })
  }, [autocomplete, isJava, completionDismissed, completionExplicit, sourceAction, importLine, path, value, projectClasses])

  const detectedParamInfo = useMemo(() => {
    if ((!autocomplete && !paramInfoOpen) || !isJava || importLine?.path !== path) return null
    return getJavaParameterInfo(path, value, importLine.line, importLine.column, { projectClasses })
  }, [autocomplete, paramInfoOpen, isJava, importLine, path, value, projectClasses])

  const paramInfoCallKey = detectedParamInfo
    ? `${detectedParamInfo.line}:${detectedParamInfo.offset}:${detectedParamInfo.methodName}`
    : ''

  const importHasPriority = Boolean(currentImport)
  const hasInlineQuickFixOrImport = Boolean(importHasPriority || (!completionResult && sourceAction))

  const paramInfo = (detectedParamInfo && (paramInfoOpen || (autocomplete && !hasInlineQuickFixOrImport && paramInfoCallKey !== paramInfoDismissedKey)))
    ? detectedParamInfo
    : null

  useEffect(() => {
    if (paramInfoDismissedKey && paramInfoCallKey !== paramInfoDismissedKey) {
      setParamInfoDismissedKey('')
    }
    if (paramInfoOpen && !detectedParamInfo) {
      setParamInfoOpen(false)
      setParamInfoAnchor(null)
    }
  }, [paramInfoOpen, detectedParamInfo, paramInfoCallKey, paramInfoDismissedKey])
  useEffect(() => {
    setCompletionIndex(0)
  }, [completionResult])
  useEffect(() => {
    const el = completionPopupRef.current?.querySelector('.java-completion-item.active')
    el?.scrollIntoView({ block: 'nearest' })
  }, [completionIndex, completionResult])
  const inlineAction = (completionExplicit && completionResult)
    ? completionResult
    : (currentImport || sourceAction || completionResult)

  const measureCharAnchor = useCallback((targetLine, targetOffsetInLine, { preferAbove = false, forceFlipHeight = 0 } = {}) => {
    if (!frame.current || !highlight.current || !targetLine) return null
    const row = highlight.current.querySelector(`[data-source-line="${targetLine}"]`)
    if (!row) return null
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    let remaining = Math.max(0, targetOffsetInLine || 0)
    let node
    let lastNode = null
    while ((node = walker.nextNode())) {
      lastNode = node
      if (remaining <= node.length) break
      remaining -= node.length
    }
    let rect
    if (node && node.length > 0) {
      const range = document.createRange()
      if (remaining < node.length) {
        range.setStart(node, remaining)
        range.setEnd(node, remaining + 1)
        rect = range.getBoundingClientRect()
      } else {
        range.setStart(node, node.length - 1)
        range.setEnd(node, node.length)
        const endRect = range.getBoundingClientRect()
        rect = { left: endRect.right, right: endRect.right, top: endRect.top, bottom: endRect.bottom }
      }
    } else if (lastNode && lastNode.length > 0) {
      const range = document.createRange()
      range.setStart(lastNode, lastNode.length - 1)
      range.setEnd(lastNode, lastNode.length)
      const endRect = range.getBoundingClientRect()
      rect = { left: endRect.right, right: endRect.right, top: endRect.top, bottom: endRect.bottom }
    } else {
      rect = row.getBoundingClientRect()
    }
    const bounds = frame.current.getBoundingClientRect()
    const viewport = highlight.current.getBoundingClientRect()
    if (rect.bottom < viewport.top || rect.top > viewport.bottom || rect.right < viewport.left || rect.left > viewport.right) {
      return null
    }
    const left = Math.max(8, Math.min(rect.left - bounds.left - 8, bounds.width - 330))
    const spaceBelow = viewport.bottom - rect.bottom
    const spaceAbove = rect.top - viewport.top
    const above = preferAbove
      ? rect.top - bounds.top >= 46
      : forceFlipHeight
        ? (spaceBelow < forceFlipHeight && spaceAbove > spaceBelow)
        : rect.top - bounds.top >= 46
    const top = above ? rect.top - bounds.top - 7 : rect.bottom - bounds.top + 7
    return { left, top, above }
  }, [])

  const positionInlineAction = useCallback(() => {
    if (!inlineAction || !importLine) {
      setImportAnchor(null)
      return
    }
    const isCompletionInline = Boolean(completionResult && inlineAction === completionResult)
    setImportAnchor(measureCharAnchor(importLine.line, inlineAction.offset, {
      preferAbove: !isCompletionInline,
      forceFlipHeight: isCompletionInline ? 220 : 0
    }))
  }, [inlineAction, importLine, completionResult, measureCharAnchor])

  useLayoutEffect(() => {
    if (!paramInfo || !importLine) {
      setParamInfoAnchor(null)
      return
    }
    setParamInfoAnchor(measureCharAnchor(paramInfo.line || importLine.line, paramInfo.offset ?? importLine.column, { preferAbove: true }))
  }, [paramInfo, importLine, measureCharAnchor])

  useLayoutEffect(() => {
    positionInlineAction()
    if (!inlineAction || !frame.current) return
    const observer = new ResizeObserver(positionInlineAction)
    observer.observe(frame.current)
    if (highlight.current) observer.observe(highlight.current)
    return () => observer.disconnect()
  }, [positionInlineAction, inlineAction])

  const applySourceAction = (action) => {
    if (!action) return
    setCompletionExplicit(false)
    setCompletionDismissed(true)
    setParamInfoDismissedKey('')
    replaceEditorSource(action.source)
    setImportLine(null)
    const targetOffset = action.source.slice(0, action.caret).replace(/\r\n/g, '\n').length
    requestAnimationFrame(() => {
      jumpToOffset(targetOffset)
      if (isJava) {
        const normalized = action.source.replace(/\r\n/g, '\n')
        const prefix = normalized.slice(0, targetOffset)
        const nextLine = prefix.split('\n').length
        const nextCol = targetOffset - prefix.lastIndexOf('\n') - 1
        skipCompletionReset.current = true
        setImportLine({ path, line: nextLine, column: Math.max(0, nextCol) })
      }
    })
  }

  const applyImport = (qualified) => {
    if (!importSuggestions.includes(qualified)) return
    const field = editor.current
    const before = field.value.slice(0, field.selectionStart).split('\n')
    const line = visibleLines[before.length - 1]?.realLine || 1
    const column = Math.min(before.at(-1).length, rawLines[line - 1].length)
    const position = rawLines.slice(0, line - 1).reduce((offset, text) => offset + text.length + 1, column)
    const updated = insertJavaImport(value, qualified)
    replaceEditorSource(updated.source)
    setImportLine(null)
    requestAnimationFrame(() => {
      const nextOffset = position + (position >= updated.offset ? updated.length : 0)
      jumpToOffset(nextOffset)
      const normalized = updated.source.replace(/\r\n/g, '\n')
      const prefix = normalized.slice(0, nextOffset)
      const nextLine = prefix.split('\n').length
      const nextCol = nextOffset - prefix.lastIndexOf('\n') - 1
      skipCompletionReset.current = true
      setCompletionDismissed(false)
      setImportLine({ path, line: nextLine, column: Math.max(0, nextCol) })
    })
  }

  const handleBracketAutoClose = (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return false
    const field = event.currentTarget
    const start = field.selectionStart
    const end = field.selectionEnd

    // Only auto-close '(' and '{' (never '<', '[', quotes, to prevent breaking comparison operators like '<')
    const pairs = {
      '(': ')',
      '{': '}'
    }
    const closingChars = new Set([')', '}'])

    // 1. Backspace: delete matching pair if cursor is between () or {}
    if (event.key === 'Backspace' && start === end && start > 0) {
      const prev = field.value[start - 1]
      const next = field.value[start]
      if (
        (prev === '(' && next === ')') ||
        (prev === '{' && next === '}')
      ) {
        event.preventDefault()
        field.setRangeText('', start - 1, start + 1, 'end')
        field.setSelectionRange(start - 1, start - 1)
        handleEditorChange(field.value)
        return true
      }
    }

    // 2. Overtype closing character
    if (closingChars.has(event.key) && start === end && field.value[start] === event.key) {
      event.preventDefault()
      field.setSelectionRange(start + 1, start + 1)
      return true
    }

    // 3. Auto-close opening pair
    if (pairs[event.key]) {
      const close = pairs[event.key]
      event.preventDefault()
      if (start !== end) {
        // Wrap selected text: e.g. (selected) or {selected}
        const selected = field.value.slice(start, end)
        field.setRangeText(event.key + selected + close, start, end, 'select')
        field.setSelectionRange(start + 1, end + 1)
      } else {
        // Insert pair and place caret in between
        field.setRangeText(event.key + close, start, end, 'end')
        field.setSelectionRange(start + 1, start + 1)
      }
      handleEditorChange(field.value)
      return true
    }

    return false
  }

  const indent = (event) => {
    if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
    const field = event.currentTarget
    const start = field.selectionStart
    event.preventDefault()
    field.setRangeText('  ', start, field.selectionEnd, 'end')
    handleEditorChange(field.value)
  }

  const lineDiagnosticsForHover = hintTarget?.source === value ? (byLine.get(hintTarget.line) || []) : []
  const diagnosticOnHover = hintTarget?.source === value && (lineDiagnosticsForHover.find((diagnostic) => {
    const range = javaDiagnosticTarget(rawLines[hintTarget.line - 1], diagnostic)
    return range && hintTarget.column >= range.start && hintTarget.column <= range.end
  }) || lineDiagnosticsForHover[0])
  const hoverClassFix = hintTarget?.source === value ? classFixForLine(hintTarget.line) : null
  const hoverPackagePrivate = hoverClassFix && makeJavaTypePackagePrivate(value, hintTarget.line, hoverClassFix)
  const hoverHint = hintTarget && hintTarget.source === value
    ? getJavaHint(value, hintTarget.line, hintTarget.column, byLine.get(hintTarget.line) || []) ||
      (hoverClassFix ? { diagnostic: { severity: 'error', message: hoverClassFix.message } } : null)
    : null
  const hoverDetails = diagnosticOnHover || hoverHint?.diagnostic
  const diagnosticRange = hintTarget && javaDiagnosticTarget(rawLines[hintTarget.line - 1], hoverDetails)
  const variableName = hoverDetails?.message.match(/symbol:\s+variable\s+([^\s·]+)/)?.[1]
  const canRenameReference = Boolean(variableName)
  const inferredVarType = variableName && hintTarget ? inferVariableType(rawLines[hintTarget.line - 1], variableName) : 'int'
  const variableActions = canRenameReference ? javaVariableActions(value, outline, hintTarget.line, variableName) : []

  // Missing method quick fix (e.g. "cannot find symbol ... symbol: method calculateTotal(int,String)")
  const methodSymbol = hoverDetails?.message.match(/symbol:\s+method\s+([\w$]+)\s*(?:\(([^)]*)\))?/)
  const missingMethodName = methodSymbol?.[1]
  const missingMethodParams = methodSymbol?.[2] || ''
  const methodAction = missingMethodName && hintTarget
    ? javaMethodActions(value, outline, hintTarget.line, missingMethodName, missingMethodParams, rawLines[hintTarget.line - 1])
    : null
  const declaration = declarationDraft && variableActions.find(({ label }) => label === declarationDraft.label)
  const declarationEdit = declaration?.edit(declarationDraft.type, declarationDraft.initializer)
  const suggestedParameter = canRenameReference && javaParameterSuggestion(outline, hintTarget.line, diagnosticRange.text)
  const replaceReference = (name) => {
    const change = javaReferenceChange(value, rawLines, hintTarget.line, diagnosticRange, name)
    if (change) {
      applySourceAction(change)
      dismissHint()
    }
  }
  const hintTypes = hoverDetails?.message.match(/incompatible types: (.+?) cannot be converted to ([^·]+)/)

  const dismissHint = () => {
    pointerToken.current = null
    clearTimeout(hintTimer.current)
    setHintTarget(null)
    setReferenceDraft(null)
    setDeclarationDraft(null)
  }

  const scheduleHintClose = () => {
    pointerToken.current = null
    clearTimeout(hintTimer.current)
    hintTimer.current = setTimeout(dismissHint, 220)
  }

  const previewJavaHint = (event) => {
    lastMouseCoords.current = { x: event.clientX, y: event.clientY }
    if (!highlight.current || event.pointerType === 'touch' || event.buttons) return

    const sym = getSymbolAtCoords(event.clientX, event.clientY)
    if (!sym) {
      if (pointerToken.current !== null) scheduleHintClose()
      setHoveredSymbol(null)
      return
    }

    if (event.shiftKey || event.ctrlKey || event.metaKey || isShiftDown || isModifierDown) {
      // Underline token with IntelliJ hyperlink on Ctrl/Cmd/Shift
      setHoveredSymbol(sym.word)
    } else {
      setHoveredSymbol(null)
    }

    if (!isJava) return

    const line = sym.line
    const column = sym.column
    const lineDiagnostics = byLine.get(line) || []
    const punctuation = lineDiagnostics.some((item) => item.column - 1 === column)
    if (!sym.word && !punctuation && !lineDiagnostics.length) {
      if (pointerToken.current !== null) scheduleHintClose()
      return
    }
    const key = line + ':' + sym.offset
    if (key === pointerToken.current) return
    pointerToken.current = key
    clearTimeout(hintTimer.current)
    const bounds = frame.current?.getBoundingClientRect() || { left: 0, top: 0, width: 600, height: 400 }
    const hintLeft = Math.max(8, Math.min(event.clientX - bounds.left, bounds.width - 462))
    const hintTop = Math.max(8, Math.min(event.clientY - bounds.top + 14, bounds.height - 190))
    hintTimer.current = setTimeout(() => setHintTarget({ source: value, line, column, left: hintLeft, top: hintTop }), 380)
  }

  const currentJavaLine = importLine?.path === path ? importLine.line : null
  const methodDiagnostic = isJava && /\.\s*[\w$]+\s*\(/.test(rawLines[currentJavaLine - 1] || '')
    ? byLine.get(currentJavaLine)?.find(({ severity, message }) => severity === 'error' &&
      /\bmethod\b|incompatible types|no suitable/i.test(message))
    : null

  const braceLineStart = braceCaret?.path === path && braceCaret.line > 0
    ? rawLines.slice(0, braceCaret.line - 1).reduce((total, line) => total + line.length + 1, 0)
    : -1
  const braceOffset = braceLineStart < 0 ? -1 : braceLineStart + braceCaret.column
  const selectedBrace = javaBraces.pairs.has(braceOffset) ? braceOffset
    : braceCaret?.column > 0 && javaBraces.pairs.has(braceOffset - 1) ? braceOffset - 1 : -1
  const matchingBrace = javaBraces.pairs.get(selectedBrace)
  const matchingLabel = /[()]/.test(value[selectedBrace] || '') ? 'parenthesis' : 'brace'
  useEffect(() => {
    if (!onMatchingBraceChange) return
    if (isJava && matchingBrace) {
      const targetOffset = value.slice(0, matchingBrace.offset).replace(/\r\n/g, '\n').length
      onMatchingBraceChange({
        path,
        label: matchingLabel,
        line: matchingBrace.line,
        offset: targetOffset,
        caretOffset: selectedBrace
      })
    } else {
      onMatchingBraceChange(null)
    }
  }, [isJava, matchingBrace, matchingLabel, path, value, selectedBrace, onMatchingBraceChange])

  useEffect(() => () => onMatchingBraceChange?.(null), [onMatchingBraceChange])
  const braceColumns = new Map()
  if (matchingBrace) {
    braceColumns.set(braceCaret.line, new Set([selectedBrace - braceLineStart]))
    const matchLineStart = value.lastIndexOf('\n', matchingBrace.offset - 1) + 1
    const columns = braceColumns.get(matchingBrace.line) || new Set()
    columns.add(matchingBrace.offset - matchLineStart)
    braceColumns.set(matchingBrace.line, columns)
  }

  const renderJavaTokens = (tokens, line) => {
    const ranges = line?.isFolded ? [] : (byLine.get(line?.realLine) || []).flatMap((diagnostic) => {
      const target = javaDiagnosticTarget(rawLines[line.realLine - 1], diagnostic)
      return target ? [{ ...target, style: 'java-token-' + diagnostic.severity }] : []
    })
    for (const column of line?.isFolded ? [] : braceColumns.get(line?.realLine) || []) {
      ranges.push({ start: column, end: column + 1, style: 'java-brace-match' })
    }
    let offset = 0
    const isHyperlinkActive = Boolean((isModifierDown || isShiftDown) && hoveredSymbol)
    return tokens.map(({ text, kind }, index) => {
      const start = offset
      offset += text.length
      const isWord = /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(text)
      const tokenKind = kind || (isWord ? 'ident' : '')
      const isHyperlink = isHyperlinkActive && text === hoveredSymbol
      const decorations = ranges.filter((range) => range.end > start && range.start < offset)
      if (!decorations.length) {
        const cls = [tokenKind ? `java-${tokenKind}` : '', isHyperlink ? 'java-token-hyperlink' : ''].filter(Boolean).join(' ')
        return cls ? <span className={cls} key={index} data-col={start} data-token={text}>{text}</span> : <span key={index} data-col={start}>{text}</span>
      }
      const boundaries = [...new Set([start, offset, ...decorations.flatMap((range) =>
        [Math.max(range.start, start), Math.min(range.end, offset)])])].sort((a, b) => a - b)
      return (
        <span className={tokenKind ? `java-${tokenKind}` : undefined} key={index} data-col={start} data-token={text}>
          {boundaries.slice(0, -1).map((position, part) => {
            const classes = decorations.filter((range) => range.start <= position && range.end > position).map((range) => range.style)
            if (isHyperlink) classes.push('java-token-hyperlink')
            const segment = text.slice(position - start, boundaries[part + 1] - start)
            return classes.length ? <span className={classes.join(' ')} key={position}>{segment}</span> : segment
          })}
        </span>
      )
    })
  }

  const formatDocument = async () => {
    if (formatStatus?.pending) return
    if (isJson) {
      try {
        const formatted = formatJsonSource(value)
        replaceEditorSource(formatted)
        setFormatStatus({ message: 'JSON formatted' })
      } catch (error) {
        setFormatStatus({ message: error.message || 'Invalid JSON syntax.' })
      }
      return
    }
    if (isYaml) {
      try {
        const formatted = formatYamlSource(value)
        replaceEditorSource(formatted)
        setFormatStatus({ message: 'YAML formatted' })
      } catch (error) {
        setFormatStatus({ message: error.message || 'Invalid YAML syntax.' })
      }
      return
    }
    if (!isJava) return
    if (import.meta.env.MODE === 'pages') {
      setFormatStatus({ message: 'Java formatting requires the Ather Studio desktop app.' })
      return
    }
    const field = editor.current
    const requestedSource = value
    const requestedDisplay = field.value
    const requestedFile = field.getAttribute('aria-label')
    setFormatStatus({ pending: true })
    try {
      const res = await fetch('/api/java/format', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: requestedSource })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      if (editor.current === field && field.value === requestedDisplay && field.getAttribute('aria-label') === requestedFile) {
        replaceEditorSource(data.source)
        setFormatStatus({ message: 'Java formatted' })
      } else {
        setFormatStatus(null)
      }
    } catch (error) {
      setFormatStatus({ message: error instanceof SyntaxError ? 'Java formatting requires the Ather Studio desktop app.' : error.message })
    }
  }

  const importAllMissing = () => {
    if (!isJava) return
    const { source: next, added } = insertAllJavaImports(value)
    if (added.length > 0 && next !== value) {
      replaceEditorSource(next)
      setFormatStatus({ message: `Added ${added.length} ${added.length === 1 ? 'import' : 'imports'}` })
    } else {
      setFormatStatus({ message: 'No missing imports' })
    }
  }

  // ── Line actions (duplicate / delete / move). They edit through the browser's own editing command
  // so Ctrl+Z still undoes them. With folded regions they first unfold, since offsets would not match.
  const editLines = (field, edit) => {
    if ((activeFolds.size ?? activeFolds.length) > 0) {
      activeFolds.forEach(toggleFold)
      return
    }
    const text = field.value
    const start = field.selectionStart
    const end = field.selectionEnd
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const lastChar = end > start && text[end - 1] === '\n' ? end - 1 : end
    let lineEnd = text.indexOf('\n', lastChar)
    if (lineEnd < 0) lineEnd = text.length
    edit({ text, start, end, lineStart, lineEnd })
  }
  const replaceRange = (field, from, to, insert) => {
    field.focus()
    field.setSelectionRange(from, to)
    if (insert) {
      if (!document.execCommand('insertText', false, insert)) field.setRangeText(insert, from, to, 'end')
    } else if (!document.execCommand('delete')) {
      field.setRangeText('', from, to, 'end')
    }
  }
  const duplicateLine = (field) => editLines(field, ({ text, start, end, lineStart, lineEnd }) => {
    if (start !== end) {
      const selected = text.slice(start, end)
      replaceRange(field, end, end, selected)
      field.setSelectionRange(end, end + selected.length)
      return
    }
    const line = text.slice(lineStart, lineEnd)
    replaceRange(field, lineEnd, lineEnd, '\n' + line)
    const caret = lineEnd + 1 + (start - lineStart)
    field.setSelectionRange(caret, caret)
  })
  const deleteLine = (field) => editLines(field, ({ text, lineStart, lineEnd }) => {
    if (!text) return
    const from = lineEnd < text.length ? lineStart : Math.max(0, lineStart - 1)
    const to = lineEnd < text.length ? lineEnd + 1 : text.length
    if (from === to) return
    replaceRange(field, from, to, '')
    const caret = Math.min(from + (lineEnd < text.length ? 0 : 1), field.value.length)
    field.setSelectionRange(caret, caret)
  })
  const moveLine = (field, direction) => editLines(field, ({ text, start, end, lineStart, lineEnd }) => {
    const block = text.slice(lineStart, lineEnd)
    if (direction < 0) {
      if (lineStart === 0) return
      const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1
      const prev = text.slice(prevStart, lineStart - 1)
      replaceRange(field, prevStart, lineEnd, block + '\n' + prev)
      field.setSelectionRange(start - prev.length - 1, end - prev.length - 1)
    } else {
      if (lineEnd >= text.length) return
      let nextEnd = text.indexOf('\n', lineEnd + 1)
      if (nextEnd < 0) nextEnd = text.length
      const next = text.slice(lineEnd + 1, nextEnd)
      replaceRange(field, lineStart, nextEnd, next + '\n' + block)
      field.setSelectionRange(start + next.length + 1, end + next.length + 1)
    }
  })

  const commentSyntax = useMemo(() => {
    const base = (path.split(/[\\/]/).pop() || '').toLowerCase()
    if (base === 'dockerfile' || base === 'makefile' || ['py', 'sh', 'bash', 'zsh', 'yml', 'yaml', 'toml', 'properties', 'env', 'ini', 'conf', 'rb', 'r'].includes(ext)) {
      return { kind: 'line', token: '#' }
    }
    if (['html', 'htm', 'xml', 'svg', 'md', 'markdown', 'pom'].includes(ext)) {
      return { kind: 'block', open: '<!--', close: '-->' }
    }
    if (ext === 'css') {
      return { kind: 'block', open: '/*', close: '*/' }
    }
    return { kind: 'line', token: '//' }
  }, [path, ext])

  const toggleComment = (field) => editLines(field, ({ text, start, end, lineStart, lineEnd }) => {
    const block = text.slice(lineStart, lineEnd)
    const lines = block.split('\n')
    const hasNonEmpty = lines.some((line) => line.trim().length > 0)
    let nextBlock = block
    let firstDelta = 0

    if (commentSyntax.kind === 'line') {
      const token = commentSyntax.token
      const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const prefixed = new RegExp(`^(\\s*)${esc} ?`)
      const shouldUncomment = hasNonEmpty && lines.every((line) => !line.trim() || prefixed.test(line))

      if (shouldUncomment) {
        nextBlock = lines.map((line, index) => {
          if (!line.trim()) return line
          const updated = line.replace(prefixed, '$1')
          if (index === 0) firstDelta = updated.length - line.length
          return updated
        }).join('\n')
      } else {
        const minIndent = hasNonEmpty
          ? Math.min(...lines.filter((line) => line.trim()).map((line) => line.match(/^\s*/)[0].length))
          : (lines[0].match(/^\s*/)?.[0].length || 0)
        nextBlock = lines.map((line, index) => {
          if (hasNonEmpty && !line.trim()) return line
          const pad = line.slice(0, minIndent)
          const rest = line.slice(minIndent)
          const updated = `${pad}${token} ${rest}`
          if (index === 0) firstDelta = updated.length - line.length
          return updated
        }).join('\n')
      }
    } else {
      const { open, close } = commentSyntax
      const escOpen = open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const escClose = close.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const wrapped = new RegExp(`^(\\s*)${escOpen}\\s?(.*?)\\s?${escClose}(\\s*)$`)
      const shouldUnwrap = hasNonEmpty && lines.every((line) => !line.trim() || wrapped.test(line))

      if (shouldUnwrap) {
        nextBlock = lines.map((line, index) => {
          if (!line.trim()) return line
          const updated = line.replace(wrapped, '$1$2$3')
          if (index === 0) firstDelta = updated.length - line.length
          return updated
        }).join('\n')
      } else {
        nextBlock = lines.map((line, index) => {
          if (hasNonEmpty && !line.trim()) return line
          const indent = line.match(/^\s*/)[0]
          const body = line.slice(indent.length).trimEnd()
          const updated = `${indent}${open} ${body} ${close}`
          if (index === 0) firstDelta = updated.length - line.length
          return updated
        }).join('\n')
      }
    }

    replaceRange(field, lineStart, lineEnd, nextBlock)
    if (start === end) {
      const caret = Math.max(lineStart, start + firstDelta)
      field.setSelectionRange(caret, caret)
    } else {
      field.setSelectionRange(lineStart, lineStart + nextBlock.length)
    }
  })

  const parseJavaParams = (raw) => {
    if (!raw || !raw.trim()) return []
    const items = []
    let depth = 0
    let current = ''
    for (const ch of raw) {
      if (ch === '<' || ch === '(' || ch === '[') depth++
      else if (ch === '>' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
      if (ch === ',' && depth === 0) {
        items.push(current.trim())
        current = ''
      } else {
        current += ch
      }
    }
    if (current.trim()) items.push(current.trim())
    return items.map((param) => {
      const cleaned = param.replace(/@[\w$.]+(?:\([^)]*\))?\s*/g, '').replace(/\s*=\s*.*$/, '').trim()
      const match = cleaned.match(/([A-Za-z_$][\w$]*)\s*(?:\[\s*\])*$/)
      return match ? match[1] : null
    }).filter(Boolean)
  }

  const insertJavaComment = (field) => {
    if (!isJava) return false
    const text = field.value
    const start = field.selectionStart
    const end = field.selectionEnd

    // 1. Inline / multi-line selection: toggle Java /* ... */ block comment
    if (start !== end) {
      const selected = text.slice(start, end)
      const trimmed = selected.trim()
      if (trimmed.startsWith('/*') && trimmed.endsWith('*/')) {
        const inner = trimmed.slice(2, -2).replace(/^\s|\s$/g, '')
        replaceRange(field, start, end, inner)
        field.setSelectionRange(start, start + inner.length)
      } else {
        const wrapped = `/* ${selected} */`
        replaceRange(field, start, end, wrapped)
        field.setSelectionRange(start, start + wrapped.length)
      }
      return true
    }

    // 2. Declaration line: generate /** ... */ Javadoc stub when not already documented
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    let lineEnd = text.indexOf('\n', start)
    if (lineEnd < 0) lineEnd = text.length
    const line = text.slice(lineStart, lineEnd)
    const indent = line.match(/^\s*/)?.[0] || ''
    const trimmedLine = line.trim()

    const prevText = text.slice(0, lineStart).trimEnd()
    const hasJavadocAbove = prevText.endsWith('*/')

    if (!hasJavadocAbove && trimmedLine && !trimmedLine.startsWith('//') && !trimmedLine.startsWith('/*') && !trimmedLine.startsWith('*')) {
      const typeMatch = trimmedLine.match(/^(?:(?:public|protected|private|abstract|static|final|sealed|non-sealed)\s+)*(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/)
      const methodMatch = !typeMatch && trimmedLine.match(/^(?:(?:public|protected|private|static|final|abstract|synchronized|default|native|strictfp)\s+)*(?:<[^>{}]+>\s+)?(?:([\w$.<>?,\[\] ]+?)\s+)?([A-Za-z_$][\w$]*)\s*\(([^;{}()]*)\)\s*(?:throws\s+[^;{}]+)?(?:\{|;|$)/)
      const fieldMatch = !typeMatch && !methodMatch && trimmedLine.match(/^(?:(?:public|protected|private|static|final|transient|volatile)\s+)+[\w$.<>?,\[\] ]+\s+[A-Za-z_$][\w$]*\s*(?:=[^;]+)?;$/)

      const isValidMethod = methodMatch && !/^(?:if|for|while|switch|catch|return|throw|new|else|super|this)\b/.test(methodMatch[2])

      if (typeMatch || isValidMethod || fieldMatch) {
        const docLines = [`${indent}/**`, `${indent} * `]
        if (isValidMethod) {
          const returnType = (methodMatch[1] || '').trim()
          const params = parseJavaParams(methodMatch[3])
          for (const p of params) docLines.push(`${indent} * @param ${p} `)
          if (returnType && returnType !== 'void') docLines.push(`${indent} * @return `)
        }
        docLines.push(`${indent} */`)
        const insertText = docLines.join('\n') + '\n'
        replaceRange(field, lineStart, lineStart, insertText)
        const caret = lineStart + docLines[0].length + 1 + docLines[1].length
        field.setSelectionRange(caret, caret)
        return true
      }
    }

    // 3. Fallback on any other Java line: toggle // comment
    toggleComment(field)
    return true
  }

  // Runs a keymap editor action. Returns true when the key was handled.
  const runEditorAction = (action, event) => {
    const field = event.currentTarget
    switch (action) {
      case 'duplicateLine': duplicateLine(field); return true
      case 'deleteLine': deleteLine(field); return true
      case 'moveLineUp': moveLine(field, -1); return true
      case 'moveLineDown': moveLine(field, 1); return true
      case 'toggleComment': toggleComment(field); return true
      case 'javaComment': return insertJavaComment(field)
      case 'formatCode':
        if (!isFormattable) return false
        void formatDocument()
        return true
      case 'findInFile': openSearch(); return true
      case 'compileCheck':
        if (!isJava || !isValidatable) return false
        setJavaCheckRequest({ path, at: Date.now() })
        return true
      case 'gotoDeclaration': {
        const wordInfo = getWordAtOffset(field.value, field.selectionStart)
        if (wordInfo) return jumpToDefinitionOrUsage(wordInfo.word, wordInfo.start)
        return false
      }
      case 'findUsages': {
        const wordInfo = getWordAtOffset(field.value, field.selectionStart)
        if (!wordInfo || !onFindUsages) return false
        const { primaryDef } = analyzeSymbol(field.value, wordInfo.word, wordInfo.start)
        void onFindUsages(wordInfo.word, {
          path,
          value: field.value,
          offset: wordInfo.start,
          kind: primaryDef?.kind,
          signature: primaryDef?.signature,
          preferSingleJump: false
        })
        return true
      }
      case 'quickFix':
        if (isJava && currentImport) { applyImport(currentImport.qualified); return true }
        if (methodAction) { applySourceAction(methodAction); dismissHint(); return true }
        if (declarationEdit) { applySourceAction(declarationEdit); dismissHint(); return true }
        if (sourceAction) { applySourceAction(sourceAction); return true }
        return false
      case 'toggleBreakpoint':
        if (!isJava) return false
        onToggleBreakpoint?.(field.value.slice(0, field.selectionStart).split('\n').length)
        return true
      default:
        return false
    }
  }

  // Apply full-source actions without losing content hidden by folds.
  const replaceEditorSource = (source) => {
    activeFolds.forEach(toggleFold)
    onChange(source)
  }

  const getCaretLineAndCol = useCallback((field) => {
    const pos = field?.selectionStart ?? 0
    const src = field?.value ?? value
    const before = src.slice(0, pos)
    const lineIdx = before.split('\n').length - 1
    const line = visibleLines[lineIdx]?.realLine || lineIdx + 1
    const column = pos - before.lastIndexOf('\n') - 1
    return { pos, line, column }
  }, [value, visibleLines])

  const openGenerateDialog = useCallback(() => {
    if (!isJava) {
      setFormatStatus({ message: 'Code generation is available for Java files.' })
      return
    }
    const field = editor.current
    const caretLine = field ? getCaretLineAndCol(field).line : activeCaretLine
    const classInfo = inspectEnclosingJavaClass(value, caretLine)
    if (!classInfo) {
      setFormatStatus({ message: 'Place caret inside a Java class to generate code.' })
      return
    }
    setGenerateModal({
      step: 'menu',
      classInfo,
      insertLine: caretLine,
      selectedFields: classInfo.fields.map((f) => f.name),
      overridables: listOverridableMethods(classInfo, projectClasses),
      selectedMethods: []
    })
  }, [isJava, value, activeCaretLine, projectClasses, getCaretLineAndCol])

  const applyRefactorResult = useCallback((res, label) => {
    if (!res || typeof res.source !== 'string') return false
    replaceEditorSource(res.source)
    if (typeof res.caret === 'number') {
      requestAnimationFrame(() => jumpToOffset(res.caret))
    }
    if (label) setFormatStatus({ message: label })
    return true
  }, [jumpToOffset])

  const formatOverrideKey = (meth) => {
    const p = Array.isArray(meth.params) ? meth.params.join(', ') : (meth.params || '')
    return `${meth.name}(${p.replace(/\s+/g, ' ').trim()})`
  }

  const triggerGenerateChoice = useCallback((kind) => {
    if (!generateModal?.classInfo) return
    const { classInfo, insertLine } = generateModal
    if (kind === 'toString') {
      const res = generateToString(value, classInfo, classInfo.fields.map((f) => f.name), insertLine)
      setGenerateModal(null)
      applyRefactorResult(res, 'Generated toString()')
      return
    }
    if (kind === 'equalsHashCode') {
      const res = generateEqualsHashCode(value, classInfo, classInfo.fields.map((f) => f.name), insertLine)
      setGenerateModal(null)
      applyRefactorResult(res, 'Generated equals() and hashCode()')
      return
    }
    if (kind === 'override') {
      setGenerateModal((prev) => ({
        ...prev,
        step: 'override',
        actionType: kind,
        selectedMethods: prev.overridables.slice(0, 1).map(formatOverrideKey)
      }))
      return
    }
    if (classInfo.fields.length === 0 && kind === 'constructor') {
      const res = generateConstructor(value, classInfo, [], insertLine)
      setGenerateModal(null)
      applyRefactorResult(res, 'Generated constructor')
      return
    }
    if (classInfo.fields.length === 0) {
      setFormatStatus({ message: `No fields found in ${classInfo.name}.` })
      setGenerateModal(null)
      return
    }
    setGenerateModal((prev) => ({
      ...prev,
      step: 'fields',
      actionType: kind,
      selectedFields: classInfo.fields.map((f) => f.name)
    }))
  }, [generateModal, value, applyRefactorResult])

  const confirmGenerateSelection = useCallback(() => {
    if (!generateModal?.classInfo) return
    const { classInfo, actionType, selectedFields, overridables, selectedMethods, insertLine } = generateModal
    let res = null
    let label = ''
    if (actionType === 'constructor') {
      res = generateConstructor(value, classInfo, selectedFields, insertLine)
      label = 'Generated constructor'
    } else if (actionType === 'getter' || actionType === 'setter' || actionType === 'both') {
      res = generateGettersSetters(value, classInfo, selectedFields, actionType, insertLine)
      label = actionType === 'getter' ? 'Generated getters' : actionType === 'setter' ? 'Generated setters' : 'Generated getters & setters'
    } else if (actionType === 'override') {
      const chosen = overridables.filter((m) => selectedMethods.includes(formatOverrideKey(m)))
      res = generateOverrideMethods(value, classInfo, chosen, insertLine)
      label = `Generated ${chosen.length} override method${chosen.length === 1 ? '' : 's'}`
    }
    setGenerateModal(null)
    if (res) applyRefactorResult(res, label)
  }, [generateModal, value, applyRefactorResult])

  const runPromptInput = useCallback((title, defaultValue, onResult) => {
    if (window.electronAPI?.prompt) {
      void window.electronAPI.prompt({ title, message: title, defaultValue }).then((res) => {
        if (res !== null && res !== undefined) onResult(res)
      })
      return
    }
    const res = window.prompt(title, defaultValue)
    if (res !== null && res !== undefined) onResult(res)
  }, [])

  const runEditorCommand = useCallback((type) => {
    const field = editor.current
    if (type === 'formatCode') {
      if (isFormattable) void formatDocument()
      return true
    }
    if (type === 'optimizeImports') {
      if (!isJava) return false
      const next = optimizeJavaImports(value)
      if (next !== value) {
        replaceEditorSource(next)
        setFormatStatus({ message: 'Imports optimized' })
      } else {
        setFormatStatus({ message: 'Imports already clean' })
      }
      return true
    }
    if (type === 'generate') {
      openGenerateDialog()
      return true
    }
    if (type === 'paramInfo') {
      if (!isJava || !field) return false
      const { line, column } = getCaretLineAndCol(field)
      setImportLine({ path, line, column })
      const info = getJavaParameterInfo(path, value, line, column, { projectClasses })
      if (info) {
        setParamInfoDismissedKey('')
        setParamInfoOpen(true)
      } else {
        setFormatStatus({ message: 'No parameter info at caret' })
      }
      return true
    }
    if (type === 'quickDoc') {
      if (!isJava || !field) return false
      const { line, column } = getCaretLineAndCol(field)
      const doc = getJavaQuickDoc(path, value, line, column, { projectClasses })
      if (doc) {
        setQuickDocData(doc)
        setQuickDocAnchor(measureCharAnchor(line, doc.offset ?? column, { forceFlipHeight: 160 }))
        if (doc.docQuery?.name) {
          void fetchBackendJdkDoc(doc.docQuery.name, doc.docQuery.member || '').then((remote) => {
            if (!remote) return
            const matchMethod = doc.docQuery.member
              ? (remote.methods?.find((x) => x.javadoc) || remote.fields?.find((x) => x.javadoc))
              : null
            const richDoc = matchMethod?.javadoc || remote.javadoc
            if (!richDoc) return
            setQuickDocData((prev) => (prev && prev.title === doc.title ? { ...prev, javadoc: richDoc } : prev))
          })
        }
      } else {
        setFormatStatus({ message: 'No documentation found at caret' })
      }
      return true
    }
    if (type === 'extractVariable' || type === 'extractConstant' || type === 'extractMethod') {
      if (!isJava || !field) return false
      const start = field.selectionStart ?? 0
      const end = field.selectionEnd ?? start
      if (start === end) {
        setFormatStatus({ message: 'Select an expression or statements first.' })
        return true
      }
      const promptLabel = type === 'extractVariable'
        ? 'Extract Variable name:'
        : type === 'extractConstant'
          ? 'Extract Constant name:'
          : 'Extract Method name:'
      const defName = type === 'extractVariable' ? 'extracted' : type === 'extractConstant' ? 'EXTRACTED_CONST' : 'extractedMethod'
      runPromptInput(promptLabel, defName, (chosen) => {
        if (!chosen || !chosen.trim()) return
        const res = type === 'extractVariable'
          ? extractVariable(value, start, end, chosen.trim())
          : type === 'extractConstant'
            ? extractConstant(value, start, end, chosen.trim())
            : extractMethod(value, start, end, chosen.trim())
        if (!res) {
          setFormatStatus({ message: 'Could not extract selection.' })
          return
        }
        applyRefactorResult(res, `${type === 'extractVariable' ? 'Extracted variable' : type === 'extractConstant' ? 'Extracted constant' : 'Extracted method'} '${chosen.trim()}'`)
      })
      return true
    }
    if (type === 'renameSymbol') {
      if (!field) return false
      const wordInfo = getWordAtOffset(field.value, field.selectionStart)
      if (!wordInfo?.word) {
        setFormatStatus({ message: 'Place caret on a symbol to rename.' })
        return true
      }
      if (onRenameSymbol) {
        onRenameSymbol(wordInfo.word, { path, offset: wordInfo.start, value: field.value })
        return true
      }
      runPromptInput(`Rename symbol '${wordInfo.word}' to:`, wordInfo.word, (nextName) => {
        if (!nextName || !nextName.trim() || nextName.trim() === wordInfo.word) return
        const clean = nextName.trim()
        const escaped = wordInfo.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const nextSource = value.replace(new RegExp(`\\b${escaped}\\b`, 'g'), clean)
        if (nextSource !== value) {
          replaceEditorSource(nextSource)
          setFormatStatus({ message: `Renamed '${wordInfo.word}' to '${clean}'` })
        }
      })
      return true
    }
    if (type === 'gotoLine') {
      runPromptInput(`Go to line (1-${rawLines.length}):`, String(activeCaretLine), (input) => {
        const lineNum = Number.parseInt(input || '', 10)
        if (Number.isFinite(lineNum) && lineNum >= 1) {
          const clamped = Math.min(rawLines.length, Math.max(1, lineNum))
          const offset = rawLines.slice(0, clamped - 1).reduce((s, r) => s + r.length + 1, 0)
          jumpToOffset(offset)
        }
      })
      return true
    }
    return false
  }, [isFormattable, isJava, value, path, projectClasses, openGenerateDialog, getCaretLineAndCol, measureCharAnchor, applyRefactorResult, runPromptInput, getWordAtOffset, onRenameSymbol, rawLines, activeCaretLine, jumpToOffset])

  useEffect(() => {
    if (!editorCommandRequest?.at || editorCommandRequest.at === lastCommandRef.current) return
    if (editorCommandRequest.path && editorCommandRequest.path !== path) return
    lastCommandRef.current = editorCommandRequest.at
    runEditorCommand(editorCommandRequest.type)
  }, [editorCommandRequest, path, runEditorCommand])

  // Breadcrumbs (workspace -> folders -> file -> enclosing outline symbols)
  const breadcrumbs = useMemo(() => {
    const items = []
    if (workspace) {
      const rootName = workspace.split(/[/\\]/).filter(Boolean).pop() || workspace
      items.push({ label: rootName, kind: 'project', onClick: () => onRevealFolder?.('') })
    }
    const parts = (path || '').split('/').filter(Boolean)
    parts.slice(0, -1).forEach((seg, idx) => {
      const folderPath = parts.slice(0, idx + 1).join('/')
      items.push({ label: seg, kind: 'folder', onClick: () => onRevealFolder?.(folderPath) })
    })
    if (parts.length) {
      items.push({ label: parts.at(-1), kind: 'file', onClick: () => jumpToOffset(0) })
    }
    const enclosing = (outline || [])
      .filter((o) => o.startLine <= activeCaretLine && (o.endLine || o.startLine) >= activeCaretLine)
      .sort((a, b) => a.startLine - b.startLine || (b.endLine - b.startLine) - (a.endLine - a.startLine))
    for (const sym of enclosing.slice(0, 3)) {
      const offset = rawLines.slice(0, sym.startLine - 1).reduce((s, r) => s + r.length + 1, 0)
      items.push({ label: sym.name, kind: sym.kind || 'symbol', onClick: () => jumpToOffset(offset) })
    }
    return items
  }, [workspace, path, outline, activeCaretLine, rawLines, onRevealFolder, jumpToOffset])

  // Sticky Scroll headers computed from scrollTopPx + outline
  const stickyHeaders = useMemo(() => {
    if (!outline?.length || scrollTopPx <= 6) return []
    const lineHeightPx = Math.max(16, Math.round(fontSize * 1.65))
    const topLine = Math.floor(scrollTopPx / lineHeightPx) + 1
    return outline
      .filter((o) => o.canFold && o.startLine < topLine && (o.endLine || 0) >= topLine + 1)
      .sort((a, b) => a.startLine - b.startLine)
      .slice(0, 2)
      .map((item) => ({
        ...item,
        preview: (rawLines[item.startLine - 1] || '').trim(),
        offset: rawLines.slice(0, item.startLine - 1).reduce((s, r) => s + r.length + 1, 0)
      }))
  }, [outline, scrollTopPx, fontSize, rawLines])

  // Handle typing inside editor safely when folds are active
  const handleEditorChange = (newText, meta = undefined) => {
    if (activeFolds.size) {
      activeFolds.forEach(toggleFold)
      return
    }
    onChange(newText, meta)
  }

  useEffect(() => {
    if (!insertSnippetRequest?.text || !editor.current) return
    if (insertSnippetRequest.path && insertSnippetRequest.path !== path) return
    const field = editor.current
    const from = field.selectionStart ?? field.value.length
    const to = field.selectionEnd ?? from
    const nextText = field.value.slice(0, from) + insertSnippetRequest.text + field.value.slice(to)
    replaceRange(field, from, to, insertSnippetRequest.text)
    if (nextText !== value) handleEditorChange(nextText, { offset: from, force: true })
  }, [insertSnippetRequest, path])

  const cornerActions = (isValidatable || isFormattable || onToggleLineNumbers || onSave) ? (
    <div className="editor-corner-actions" role="toolbar" aria-label="Editor actions">
      {formatStatus?.message && <span className="editor-corner-note" role="status">{formatStatus.message}</span>}
      {onToggleLineNumbers && (
        <button
          type="button"
          className={`editor-corner-btn${showLineNumbers ? ' is-active' : ''}`}
          onClick={onToggleLineNumbers}
          aria-pressed={showLineNumbers}
          title={showLineNumbers ? 'Hide line numbers' : 'Show line numbers'}
          aria-label={showLineNumbers ? 'Hide line numbers' : 'Show line numbers'}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
            <path d="M3 4.5h1.5v7M3 11.5h3M9 5h4.5M9 8h4.5M9 11h4.5" opacity={showLineNumbers ? '1' : '0.45'} />
          </svg>
        </button>
      )}
      {onSave && (
        <button
          type="button"
          className="editor-corner-btn"
          onClick={onSave}
          title={saveAsDownload ? 'Download file' : 'Save file (Ctrl+S)'}
          aria-label={saveAsDownload ? 'Download file' : 'Save file'}
        >
          {saveAsDownload ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 2.5v7.5M5 7l3 3 3-3M3 12.5h10" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 2.5h8.5L13.5 4.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5Z" />
              <path d="M5.5 2.5v3.25h4.5V2.5M4.75 13.5V9.25h6.5v4.25" />
            </svg>
          )}
        </button>
      )}
      {isFormattable && (
        <button
          type="button"
          className="editor-corner-btn"
          onClick={formatDocument}
          disabled={formatStatus?.pending}
          title={isJson ? 'Format JSON' : isYaml ? 'Format YAML' : 'Format Java'}
          aria-label={isJson ? 'Format JSON' : isYaml ? 'Format YAML' : 'Format Java'}
        >
          {formatStatus?.pending ? <span className="editor-corner-spin" aria-hidden="true" /> : <PopIcon name="code" size={14} />}
        </button>
      )}
      {isJava && (
        <button
          type="button"
          className="editor-corner-btn"
          onClick={importAllMissing}
          title="Import all missing classes"
          aria-label="Import all missing classes"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 2.5v7.5M5 7l3 3 3-3M3 12.5h10" />
          </svg>
        </button>
      )}
      {isJava && isValidatable && (
        <button
          type="button"
          className={`editor-corner-btn${javaStale ? ' is-due' : ''}`}
          onClick={() => setJavaCheckRequest({ path, at: Date.now() })}
          disabled={javaChecking}
          title={javaChecking ? 'Checking with the Java compiler…' : 'Run compiler check'}
          aria-label="Run compiler check"
        >
          {javaChecking ? <span className="editor-corner-spin" aria-hidden="true" /> : <PopIcon name="hammer" size={14} />}
        </button>
      )}
      {isValidatable && (
        <details
          className="java-diagnostics-popover"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !event.currentTarget.open) return
            event.stopPropagation()
            event.currentTarget.open = false
            event.currentTarget.querySelector('summary').focus()
          }}
        >
          <summary
            className={`java-diagnostics-status is-${diagnosticStatus}`}
            title={diagnosticLabel}
            aria-label={`Diagnostics. ${diagnosticLabel}`}
          >
            <span className="java-diagnostics-icon" aria-hidden="true">
              {diagnosticStatus === 'success' ? <PopIcon name="check" size={14} /> : diagnosticStatus === 'pending' ? '…' : diagnosticStatus === 'stale' ? '•' : diagnosticStatus === 'error' ? <PopIcon name="close" size={14} /> : <PopIcon name="alert" size={14} />}
            </span>
            {problemCount > 0 && <span className="java-diagnostics-count">{problemCount}</span>}
            <span className="java-diagnostics-label">{diagnosticLabel}</span>
          </summary>
          <div className="java-diagnostics-list">
            {result?.error && <p>{result.error}</p>}
            {javaStale && <p>{validation?.path === path ? 'The code changed since the last compiler check.' : 'This file has not been checked.'} Use the hammer button to run the Java compiler check.</p>}
            {!result && !javaStale && <p>Checking {ext.toUpperCase()}…</p>}
            {result && !result.error && problemCount === 0 && <p>No syntax diagnostics.</p>}
            {problemCount > 0 && (
              <ul>
                {diagnostics.map((diagnostic, index) => {
                  const { line, column, severity, message } = diagnostic
                  const target = isJava ? javaDiagnosticTarget(rawLines[line - 1], diagnostic) : null
                  const startColumn = target?.start ?? Math.max(0, (column || 1) - 1)
                  return (
                    <li key={index} style={{ cursor: line ? 'pointer' : 'default' }} onClick={() => {
                      if (!line) return
                      activeFolds.forEach(toggleFold)
                      const offset = rawLines.slice(0, line - 1).reduce((sum, row) =>
                        sum + row.replace(/\r$/, '').length + 1, startColumn)
                      requestAnimationFrame(() => jumpToOffset(offset, target?.text.length))
                    }}>
                      <strong className={severity === 'error' ? 'java-diagnostic-error' : 'java-diagnostic-warning'}>
                        {line ? `Line ${line}:${startColumn + 1}` : 'File'} · {severity}
                        {target && <> · <code>{target.text}</code></>}
                      </strong>
                      <div>{message}</div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </details>
      )}
    </div>
  ) : null

  return (
    <div ref={frame} className={`code-editor-frame ${className}`}>
      {React.isValidElement(editorHud) ? React.cloneElement(editorHud, { breadcrumbs, cornerActions }) : editorHud}
      {(hoverHint || hoverDetails) && (
        <aside
          className="java-hover-hint"
          aria-label="Java hint"
          style={{ left: hintTarget.left, top: hintTarget.top }}
          onPointerEnter={() => clearTimeout(hintTimer.current)}
          onPointerLeave={scheduleHintClose}
          onKeyDown={(event) => { if (event.key === 'Escape') { dismissHint(); editor.current?.focus() } }}
        >
          {hoverHint?.importName && (
            <div className="java-hover-import-priority">
              <button type="button" className="ghost" onClick={() => {
                const update = insertJavaImport(value, hoverHint.importName)
                replaceEditorSource(update.source)
                dismissHint()
                editor.current?.focus()
              }}>Import {hoverHint.importName}</button>
            </div>
          )}
          {hoverDetails && (
            <header className={`java-hover-${hoverDetails.severity}`}>
              <div className="java-diagnostic-location">
                Line {hoverDetails.line}:{(diagnosticRange?.start ?? hoverDetails.column - 1) + 1}
                {diagnosticRange && <> · <code>{diagnosticRange.text}</code></>}
              </div>
              {hintTypes ? (
                <dl><dt>Required type</dt><dd><code>{hintTypes[2].trim()}</code></dd>
                  <dt>Provided</dt><dd><code>{hintTypes[1].trim()}</code></dd></dl>
              ) : hoverDetails.message}
            </header>
          )}
          {hoverDetails?.methodSuggestions?.length > 0 && diagnosticRange && (
            <div className="java-method-fixes">
              {hoverDetails.methodSuggestions.map(({ name, signature, docPath }) => (
                <div key={name} className="java-reference-actions">
                  <button type="button" className="ghost" onClick={() => replaceReference(name)}>Change to {name}()</button>
                  <a href={`https://docs.oracle.com/en/java/javase/${docPath}`} target="_blank" rel="noreferrer" title={signature}>Javadoc</a>
                  <code>{signature}</code>
                </div>
              ))}
            </div>
          )}
          {canRenameReference && (
            <div className="java-reference-actions">
              {suggestedParameter && <button type="button" className="ghost" onClick={() => replaceReference(suggestedParameter)}>Change to {suggestedParameter}</button>}
              {referenceDraft === null ? (
                <button type="button" className="ghost" onClick={() => setReferenceDraft(diagnosticRange.text)}>Rename reference…</button>
              ) : (
                <form onSubmit={(event) => { event.preventDefault(); replaceReference(referenceDraft) }}>
                  <input autoFocus aria-label="Reference name" value={referenceDraft} onChange={(event) => setReferenceDraft(event.target.value)} />
                  <button type="submit" className="ghost">Apply</button>
                </form>
              )}
            </div>
          )}
          {methodAction && (
            <div className="java-reference-actions java-declaration-actions">
              <button
                type="button"
                className="ghost"
                style={{ color: '#58a6ff', fontWeight: 600 }}
                onClick={() => {
                  applySourceAction(methodAction)
                  dismissHint()
                }}
              >
                <PopIcon name="sparkle" size={14} /> {methodAction.label}
              </button>
              <small style={{ color: 'var(--muted, #888)', display: 'block', marginTop: '2px' }}>
                Generates <code>{methodAction.preview}</code> (Alt+Enter)
              </small>
            </div>
          )}
          {variableActions.length > 0 && (
            <div className="java-reference-actions java-declaration-actions">
              {variableActions.map((action) => (
                <button type="button" className="ghost" key={action.label} onClick={() => {
                  setDeclarationDraft({
                    label: action.label,
                    type: inferredVarType,
                    initializer: getDefaultValueForType(inferredVarType)
                  })
                  setReferenceDraft(null)
                }}><PopIcon name="sparkle" size={14} /> {action.label} ‘{variableName}’ <small>({inferredVarType})</small></button>
              ))}
              {declaration && (
                <form onSubmit={(event) => {
                  event.preventDefault()
                  if (declarationEdit) {
                    applySourceAction(declarationEdit)
                    dismissHint()
                  }
                }}>
                  <label>Type <input autoFocus value={declarationDraft.type} placeholder="int" onChange={(event) =>
                    setDeclarationDraft({ ...declarationDraft, type: event.target.value })} /></label>
                  {declaration.needsValue && <label>Initial value <input value={declarationDraft.initializer} placeholder="0" onChange={(event) =>
                    setDeclarationDraft({ ...declarationDraft, initializer: event.target.value })} /></label>}
                  {declarationEdit && <code>{declarationEdit.preview.trim()}</code>}
                  <button type="submit" className="ghost" disabled={!declarationEdit}>Apply</button>
                </form>
              )}
            </div>
          )}
          {hoverPackagePrivate && <button type="button" className="ghost" onClick={() => {
            applySourceAction(hoverPackagePrivate)
            dismissHint()
          }}>{hoverPackagePrivate.label}</button>}
          {hoverClassFix && (
            <>
              <button type="button" className="ghost" onClick={() => {
                applySourceAction(hoverClassFix)
                dismissHint()
              }}>{hoverClassFix.label}</button>
              {onRenameFileToClass && hoverClassFix.previousName && (
                <button type="button" className="ghost" onClick={() => {
                  onRenameFileToClass(hoverClassFix.previousName)
                  dismissHint()
                }}>Rename file to {hoverClassFix.previousName}.java</button>
              )}
            </>
          )}
          {hoverHint?.fix && (
            <button type="button" className="ghost" onClick={() => {
              const { offset, text } = hoverHint.fix
              replaceEditorSource(value.slice(0, offset) + text + value.slice(offset))
              dismissHint()
              editor.current?.focus()
            }}>{hoverHint.fix.label}</button>
          )}
          {hoverHint?.signature && (
            <div className="java-hover-docs">
              <code>{hoverHint.signature}</code>
              <p>{hoverHint.description}</p>
              <a href={hoverHint.url} target="_blank" rel="noreferrer">Java API documentation</a>
            </div>
          )}
        </aside>
      )}
      {methodDiagnostic && (
        <div className="java-import-actions java-method-diagnostic" role="status" title={methodDiagnostic.message}>
          {methodDiagnostic.message}
        </div>
      )}
      {inlineAction && importAnchor && (
        completionResult && inlineAction === completionResult ? (() => {
          const activeIdx = Math.min(completionIndex, completionResult.items.length - 1)
          const activeItem = completionResult.items[activeIdx] || completionResult.items[0]
          const q = completionResult.prefix || ''
          return (
          <div
            ref={completionPopupRef}
            className={`java-import-popup java-completion-popup split-doc${importAnchor.above ? ' above' : ''}`}
            style={{ left: importAnchor.left, top: importAnchor.top }}
            role="listbox"
            aria-label="Java symbol suggestions"
          >
            <div className="java-completion-list">
              {completionResult.items.map((item, idx) => {
                const isActive = idx === activeIdx
                const labelText = item.displayText || item.insertText
                const matchPos = q ? labelText.toLowerCase().indexOf(q.toLowerCase()) : -1
                return (
                  <button
                    key={`${item.kind}:${item.name}:${item.detail || ''}:${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`java-completion-item${isActive ? ' active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setCompletionIndex(idx)}
                    onClick={() => applySourceAction(item)}
                  >
                    <span className={`java-completion-badge kind-${item.kind}`}>{item.badge}</span>
                    <span className="java-completion-name">
                      {matchPos >= 0 ? (
                        <>
                          {labelText.slice(0, matchPos)}
                          <mark>{labelText.slice(matchPos, matchPos + q.length)}</mark>
                          {labelText.slice(matchPos + q.length)}
                        </>
                      ) : labelText}
                    </span>
                    <code className="java-completion-type">{item.type}</code>
                  </button>
                )
              })}
            </div>
            <div className="java-completion-doc-strip">
              {activeItem?.declLine ? (
                <span>Defined at <strong>line {activeItem.declLine}</strong>: <code>{activeItem.declText || activeItem.detail}</code></span>
              ) : activeItem?.inferredFromLine ? (
                <span>Inferred from call on <strong>line {activeItem.inferredFromLine}</strong>: <code>{activeItem.inferredCallArgs || activeItem.detail}</code></span>
              ) : (
                <span className="java-completion-shortcuts">
                  <span>{activeItem?.detail ? <code>{activeItem.detail}</code> : null}{activeItem?.doc ? <span className="java-completion-summary"> — {activeItem.doc}</span> : null}</span>
                  <span><kbd>Tab</kbd>/<kbd>Enter</kbd> · <kbd>Esc</kbd></span>
                </span>
              )}
            </div>
          </div>
          )
        })() : (() => {
          const activeInlineFix = inlineAction === currentImport ? null : sourceAction
          return (
          <div className={`java-import-popup${importAnchor.above ? ' above' : ''}`}
            style={{ left: importAnchor.left, top: importAnchor.top }} role="group" aria-label={activeInlineFix ? (snippet ? "Expand Java snippet" : classFix ? "Fix Java class name" : methodFix ? "Fix Java method name" : "Quick fix") : "Add Java import"}>
            <button type="button" className="ghost" onMouseDown={(event) => event.preventDefault()}
              onClick={() => activeInlineFix ? applySourceAction(activeInlineFix) : applyImport(currentImport.qualified)}>
              <span>{activeInlineFix?.label || 'Import class…'}</span>
              <code>{activeInlineFix?.preview || currentImport.qualified}</code>
              <kbd>{activeInlineFix && snippet ? 'Tab' : 'Alt+Enter'}</kbd>
            </button>
            {activeInlineFix && packagePrivate && (
              <>
                <button type="button" className="ghost" aria-expanded={showClassActions}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => setShowClassActions(!showClassActions)}>More actions…</button>
                {showClassActions && (
                  <>
                    {onRenameFileToClass && classFix?.previousName && (
                      <button type="button" className="ghost" onMouseDown={(event) => event.preventDefault()}
                        onClick={() => { setImportLine(null); onRenameFileToClass(classFix.previousName) }}>
                        Rename file to {classFix.previousName}.java
                      </button>
                    )}
                    <button type="button" className="ghost" onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applySourceAction(packagePrivate)}>{packagePrivate.label}</button>
                  </>
                )}
              </>
            )}
          </div>
          )
        })()
      )}
      {/* Floating In-File Search Bar (Ctrl+F) */}
      {searchOpen && (
        <div className="in-file-search-bar" role="search" aria-label="Find in file">
          <div className="search-input-wrapper">
            <span className="search-icon"><PopIcon name="search" size={14} /></span>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setSearchMatchIndex(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (e.shiftKey) prevMatch()
                  else nextMatch()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  closeSearch()
                }
              }}
              placeholder="Find in file (Enter / Shift+Enter)..."
              spellCheck="false"
              autoComplete="off"
            />
            <span className="match-counter">
              {searchQuery ? `${searchMatches.length ? searchMatchIndex + 1 : 0} of ${searchMatches.length}` : '0 results'}
            </span>
          </div>

          <button
            type="button"
            className="search-nav-btn"
            onClick={prevMatch}
            disabled={!searchMatches.length}
            title="Previous match (Shift+Enter)"
            aria-label="Previous match"
          >
            <PopIcon name="chevronUp" size={14} />
          </button>
          <button
            type="button"
            className="search-nav-btn"
            onClick={nextMatch}
            disabled={!searchMatches.length}
            title="Next match (Enter)"
            aria-label="Next match"
          >
            <PopIcon name="chevronDown" size={14} />
          </button>
          <button
            type="button"
            className={`search-toggle-btn ${searchCase ? 'active' : ''}`}
            onClick={() => setSearchCase((prev) => !prev)}
            title="Match case"
            aria-label="Match case"
          >
            Aa
          </button>
          <button
            type="button"
            className="search-close-btn"
            onClick={closeSearch}
            title="Close search (Esc)"
            aria-label="Close find in file"
          >
            ×
          </button>
        </div>
      )}

      {quickDocData && quickDocAnchor && (
        <aside
          className={`java-quickdoc-popup${quickDocAnchor.above ? ' above' : ''}`}
          style={{ left: quickDocAnchor.left, top: quickDocAnchor.top }}
          role="dialog"
          aria-label="Quick Documentation"
        >
          <header className="java-quickdoc-head">
            <strong>{quickDocData.title}</strong>
            {quickDocData.location && <span>{quickDocData.location}</span>}
            <button type="button" className="ghost tiny" onClick={() => setQuickDocData(null)} aria-label="Close documentation">×</button>
          </header>
          <pre className="java-quickdoc-sig">{quickDocData.signature}</pre>
          {quickDocData.javadoc && <p className="java-quickdoc-body">{quickDocData.javadoc}</p>}
        </aside>
      )}
      {paramInfo && paramInfoAnchor && (
        <aside
          className={`java-param-popup${paramInfoAnchor.above ? ' above' : ''}`}
          style={{ left: paramInfoAnchor.left, top: paramInfoAnchor.top }}
          role="status"
          aria-label="Parameter Info"
        >
          {paramInfo.signatures.slice(0, 4).map((sig, sIdx) => (
            <div key={sIdx} className="java-param-sig">
              {paramInfo.isDeclarationHint && sIdx === 0 && <span className="java-param-sig-tag">Signature: </span>}
              <span className="java-param-ret">{sig.returnType ? `${sig.returnType} ` : ''}</span>
              <span className="java-param-fn">{paramInfo.methodName}(</span>
              {sig.params.length === 0 ? (
                <span className="java-param-empty">&lt;no parameters&gt;</span>
              ) : (
                sig.params.map((p, pIdx) => (
                  <React.Fragment key={pIdx}>
                    {pIdx > 0 && ', '}
                    <span className={pIdx === paramInfo.activeIndex ? 'java-param-active' : ''}>{p}</span>
                  </React.Fragment>
                ))
              )}
              <span className="java-param-fn">)</span>
            </div>
          ))}
        </aside>
      )}
      {generateModal && (
        <div className="java-generate-backdrop" onClick={() => setGenerateModal(null)}>
          <div className="java-generate-dialog" role="dialog" aria-label="Generate Java Code" onClick={(e) => e.stopPropagation()}>
            <header className="java-generate-head">
              <strong>
                {generateModal.step === 'menu'
                  ? `Generate in ${generateModal.classInfo.name}`
                  : generateModal.step === 'override'
                    ? 'Override / Implement Methods'
                    : `Select Fields (${generateModal.actionType})`}
              </strong>
              <button type="button" className="ghost tiny" onClick={() => setGenerateModal(null)}>×</button>
            </header>
            {generateModal.step === 'menu' ? (
              <div className="java-generate-menu">
                {[
                  ['constructor', 'Constructor', 'Generate constructor with fields'],
                  ['getter', 'Getter', 'Generate getter methods'],
                  ['setter', 'Setter', 'Generate setter methods'],
                  ['both', 'Getter and Setter', 'Generate both getters and setters'],
                  ['toString', 'toString()', 'Generate IntelliJ toString()'],
                  ['equalsHashCode', 'equals() and hashCode()', 'Generate Objects.equals / hash'],
                  ['override', 'Override / Implement Methods…', `${generateModal.overridables.length} available`]
                ].map(([id, label, hint]) => (
                  <button key={id} type="button" className="java-generate-option" onClick={() => triggerGenerateChoice(id)}>
                    <span>{label}</span>
                    <small>{hint}</small>
                  </button>
                ))}
              </div>
            ) : generateModal.step === 'fields' ? (
              <div className="java-generate-checklist">
                {generateModal.classInfo.fields.map((f) => {
                  const checked = generateModal.selectedFields.includes(f.name)
                  return (
                    <label key={f.name} className="java-generate-check-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setGenerateModal((prev) => ({
                          ...prev,
                          selectedFields: checked
                            ? prev.selectedFields.filter((x) => x !== f.name)
                            : [...prev.selectedFields, f.name]
                        }))}
                      />
                      <code>{f.name}: {f.type}</code>
                    </label>
                  )
                })}
                <div className="java-generate-actions">
                  <button type="button" className="ghost tiny" onClick={() => setGenerateModal((p) => ({ ...p, step: 'menu' }))}>Back</button>
                  <button type="button" className="primary tiny" onClick={confirmGenerateSelection}>Generate</button>
                </div>
              </div>
            ) : (
              <div className="java-generate-checklist">
                {generateModal.overridables.map((m) => {
                  const paramsText = Array.isArray(m.params) ? m.params.join(', ') : (m.params || '')
                  const sig = formatOverrideKey(m)
                  const checked = generateModal.selectedMethods.includes(sig)
                  return (
                    <label key={`${m.sourceClass}:${sig}`} className="java-generate-check-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setGenerateModal((prev) => ({
                          ...prev,
                          selectedMethods: checked
                            ? prev.selectedMethods.filter((x) => x !== sig)
                            : [...prev.selectedMethods, sig]
                        }))}
                      />
                      <code>{m.returnType} {m.name}({paramsText})</code>
                      <small>{m.sourceClass}</small>
                    </label>
                  )
                })}
                <div className="java-generate-actions">
                  <button type="button" className="ghost tiny" onClick={() => setGenerateModal((p) => ({ ...p, step: 'menu' }))}>Back</button>
                  <button type="button" className="primary tiny" disabled={!generateModal.selectedMethods.length} onClick={confirmGenerateSelection}>Generate</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <div className={`code-editor ${isJava ? 'java-editor' : ''} ${highlighted ? 'has-highlight' : ''}`} style={{ '--editor-size': `${fontSize}px`, '--editor-tab-size': tabSize }}>
        {stickyHeaders.length > 0 && (
          <div className="editor-sticky-scroll" aria-label="Sticky scope headers">
            {stickyHeaders.map((item) => (
              <button
                key={`${item.startLine}:${item.name}`}
                type="button"
                className="sticky-scroll-row"
                onClick={() => jumpToOffset(item.offset)}
                title={`Jump to line ${item.startLine}`}
              >
                <span className="sticky-line-num">{item.startLine}</span>
                <code>{item.preview}</code>
              </button>
            ))}
          </div>
        )}
        {/* Line Numbers Gutter: rendered when Show Line Numbers is enabled */}
        {/* Strictly uncopyable: user-select: none & pointer-events: none */}
        {showLineNumbers && (
        <div className="code-gutter" ref={gutter} aria-label="Line numbers">
          {visibleLines.map((lineData) => {
            const { realLine, isFoldHeader, isFolded, foldInfo } = lineData
            const lineDiags = byLine.get(realLine) || []
            const hasLineError = lineDiags.some((d) => d.severity === 'error')
            const hasLineWarn = !hasLineError && lineDiags.some((d) => d.severity === 'warning')
            return (
              <div className={`code-gutter-line ${activeCaretLine === realLine ? 'active-line' : ''} ${hasLineError ? 'error-line-gutter' : hasLineWarn ? 'warn-line-gutter' : ''}`} key={realLine}>
                {isJava && (
                  <button
                    type="button"
                    className="breakpoint-toggle"
                    tabIndex={breakpoints.has(realLine) ? 0 : -1}
                    aria-label={`Breakpoint on line ${realLine}`}
                    aria-pressed={breakpoints.has(realLine)}
                    title={`${breakpoints.has(realLine) ? 'Remove' : 'Add'} breakpoint on line ${realLine}`}
                    onClick={() => onToggleBreakpoint?.(realLine)}
                  />
                )}
                {realLine === mainLine && (
                  <button
                    type="button"
                    className="gutter-main-action"
                    aria-label="Main method run actions"
                    aria-expanded={Boolean(runMenu)}
                    onClick={(event) => {
                      const row = event.currentTarget.getBoundingClientRect()
                      const surface = event.currentTarget.closest('.code-editor').getBoundingClientRect()
                      setRunMenu(runMenu ? null : {
                        top: Math.max(0, Math.min(row.top - surface.top, surface.height - 80)),
                        left: row.right - surface.left + 4
                      })
                    }}
                  >
                    <PopIcon name="play" size={12} />
                  </button>
                )}
                {/* Method-level minimization toggle in editor gutter */}
                {isFoldHeader && foldInfo && (
                  <button
                    type="button"
                    className={`gutter-fold-btn ${isFolded ? 'folded' : 'expanded'}`}
                    aria-label={isFolded ? `Expand ${foldInfo.name}` : `Minimize ${foldInfo.name}`}
                    title={isFolded ? `Expand ${foldInfo.name} (Lines ${foldInfo.startLine}-${foldInfo.endLine})` : `Minimize ${foldInfo.name} (Lines ${foldInfo.startLine}-${foldInfo.endLine})`}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return
                      e.preventDefault()
                      e.stopPropagation()
                      toggleFold(realLine)
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (e.detail === 0) toggleFold(realLine)
                    }}
                  >
                    {isFolded ? '▸' : '▾'}
                  </button>
                )}
                <span className="code-gutter-num" aria-hidden="true">{realLine}</span>
              </div>
            )
          })}
        </div>
        )}

        {runMenu && (
          <div
            className="gutter-run-menu"
            style={runMenu}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setRunMenu(null) }}
            onKeyDown={(event) => { if (event.key === 'Escape') setRunMenu(null) }}
          >
            <button autoFocus onClick={() => { setRunMenu(false); onRunMain?.() }}>Run main()</button>
            <button disabled={!onDebugMain} onClick={() => { setRunMenu(false); onDebugMain?.() }}>Debug main()</button>
          </div>
        )}

        <div className="code-editor-field">
          {highlighted && (
            <pre ref={highlight} className={`java-highlight ${wordWrap ? 'wrap' : ''}`} aria-hidden="true">
              {highlighted.map((tokens, line) => {
                const lineData = visibleLines[line]
                const realLine = lineData?.realLine
                const lineDiags = byLine.get(realLine) || []
                const hasLineError = lineDiags.some((d) => d.severity === 'error')
                const hasLineWarn = !hasLineError && lineDiags.some((d) => d.severity === 'warning')
                return (
                  <span
                    key={realLine ?? line}
                    data-source-line={lineData?.isFolded ? undefined : realLine}
                    className={`java-source-line ${activeCaretLine === realLine ? 'java-active-line' : ''} ${breakpoints.has(realLine) ? 'java-breakpoint-line' : ''} ${debugLine === realLine ? 'java-execution-line' : ''} ${hasLineError ? 'java-error-line' : hasLineWarn ? 'java-warning-line' : ''} ${navHighlightLine === realLine ? 'java-nav-jump-highlight' : ''}`}
                  >
                    {tokens.length ? renderJavaTokens(tokens, lineData) : '\u200b'}
                    {debugLine === realLine && debugLocation?.variables?.length > 0 && (
                      <span className="java-execution-values">{[...(debugCondition === undefined ? [] : ['= ' + debugCondition]), ...debugLocation.variables.slice(0, 4).map(({ name, value }) => name + ' = ' + value)].join('   ')}</span>
                    )}
                  </span>
                )
              })}
            </pre>
          )}

          <textarea
            ref={editor}
            className="editor"
            aria-label={`Edit ${path}`}
            value={displayedValue}
            wrap={wordWrap ? 'soft' : 'off'}
            style={{ cursor: (isShiftDown || isModifierDown) ? 'pointer' : undefined }}
            onPointerMove={previewJavaHint}
            onPointerLeave={() => {
              scheduleHintClose()
              setHoveredSymbol(null)
            }}
            onPointerDown={(event) => {
              dismissHint()
            }}
            onMouseDown={(event) => {
              if (event.shiftKey || event.ctrlKey || event.metaKey) {
                event.preventDefault()
              }
            }}
            onClick={(event) => {
              if (event.shiftKey || event.ctrlKey || event.metaKey) {
                event.preventDefault()
                let sym = getSymbolAtCoords(event.clientX, event.clientY)
                if (!sym && hoveredSymbol) {
                  sym = { word: hoveredSymbol, offset: 0 }
                }
                if (!sym && editor.current) {
                  const caretInfo = getWordAtOffset(value, event.currentTarget.selectionStart)
                  if (caretInfo) {
                    sym = { word: caretInfo.word, offset: caretInfo.start }
                  }
                }
                if (sym) {
                  jumpToDefinitionOrUsage(sym.word, sym.offset)
                }
                return
              }
            }}
            onKeyUp={(event) => {
              if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Meta') {
                setIsShiftDown(false)
                setIsModifierDown(false)
                setHoveredSymbol(null)
              }
            }}
            onFocus={(event) => updateImportLine(event.currentTarget)}
            onSelect={(event) => updateImportLine(event.currentTarget)}
            onCopy={(event) => {
              const field = event.currentTarget
              const sel = field.value.slice(field.selectionStart, field.selectionEnd)
              if (sel) onCopySnippet?.(sel)
            }}
            onCut={(event) => {
              const field = event.currentTarget
              const sel = field.value.slice(field.selectionStart, field.selectionEnd)
              if (sel) onCopySnippet?.(sel)
            }}
            onChange={(event) => {
              updateImportLine(event.currentTarget, true)
              handleEditorChange(event.target.value, { offset: event.currentTarget.selectionStart })
            }}
            onKeyDown={(event) => {
              if (onUndo || onRedo) {
                const matchedUndoRedo = actionForEvent(event, bindings, 'global')
                if (matchedUndoRedo === 'undo' && onUndo) {
                  event.preventDefault()
                  event.stopPropagation()
                  onUndo()
                  return
                }
                if (matchedUndoRedo === 'redo' && onRedo) {
                  event.preventDefault()
                  event.stopPropagation()
                  onRedo()
                  return
                }
              }
              if (handleBracketAutoClose(event)) return

              if (event.altKey && event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                event.preventDefault()
                const field = event.currentTarget
                const wordInfo = getWordAtOffset(field.value, field.selectionStart)
                onPeekSymbol?.(wordInfo?.word || '', { path, offset: field.selectionStart, value: field.value })
                return
              }

              // Double-tap Alt shortcut (default: Toggle line comment, configurable in Settings → Keymap)
              if (doubleAltRef.current(event)) {
                const altActions = KEYMAP_ACTIONS
                  .filter(({ id, scope }) => scope === 'editor' && bindings[id]?.includes(DOUBLE_ALT))
                  .map(({ id }) => id)
                for (const editorAction of altActions) {
                  if (runEditorAction(editorAction, event)) {
                    event.preventDefault()
                    event.stopPropagation()
                    return
                  }
                }
              }

              // Keyboard shortcuts from the keymap (Settings → Keymap)
              const editorActions = actionsForEvent(event, bindings, 'editor')
              for (const editorAction of editorActions) {
                if (runEditorAction(editorAction, event)) {
                  event.preventDefault()
                  event.stopPropagation()
                  return
                }
              }

              if (event.key === 'Escape' && (generateModal || quickDocData || (paramInfo && !(completionResult && inlineAction === completionResult)))) {
                event.preventDefault()
                if (generateModal) setGenerateModal(null)
                else if (quickDocData) setQuickDocData(null)
                else {
                  setParamInfoOpen(false)
                  if (paramInfoCallKey) setParamInfoDismissedKey(paramInfoCallKey)
                }
                return
              }
              if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'Insert') {
                event.preventDefault()
                runEditorCommand('generate')
                return
              }
              if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey) {
                const lower = event.key.toLowerCase()
                if (lower === 'o') { event.preventDefault(); runEditorCommand('optimizeImports'); return }
                if (lower === 'v') { event.preventDefault(); runEditorCommand('extractVariable'); return }
                if (lower === 'c') { event.preventDefault(); runEditorCommand('extractConstant'); return }
                if (lower === 'm') { event.preventDefault(); runEditorCommand('extractMethod'); return }
              }
              if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
                const lower = event.key.toLowerCase()
                if (lower === 'p') { event.preventDefault(); runEditorCommand('paramInfo'); return }
                if (lower === 'q') { event.preventDefault(); runEditorCommand('quickDoc'); return }
                if (lower === 'g') { event.preventDefault(); runEditorCommand('gotoLine'); return }
              }
              if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && event.key === 'F6') {
                event.preventDefault()
                runEditorCommand('renameSymbol')
                return
              }
              if (autocomplete && isJava && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.code === 'Space') {
                event.preventDefault()
                skipCompletionReset.current = true
                setCompletionDismissed(false)
                setCompletionExplicit(true)
                updateImportLine(event.currentTarget)
                return
              }
              if (completionResult?.items?.length && inlineAction === completionResult) {
                const count = completionResult.items.length
                if (event.key === 'ArrowDown' && !event.altKey && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault()
                  setCompletionIndex((prev) => (prev + 1) % count)
                  return
                }
                if (event.key === 'ArrowUp' && !event.altKey && !event.ctrlKey && !event.metaKey) {
                  event.preventDefault()
                  setCompletionIndex((prev) => (prev - 1 + count) % count)
                  return
                }
                if ((event.key === 'Tab' || (!completionResult.hintOnly && event.key === 'Enter')) && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                  event.preventDefault()
                  const picked = completionResult.items[Math.min(completionIndex, count - 1)]
                  applySourceAction(picked)
                  return
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setCompletionDismissed(true)
                  setCompletionExplicit(false)
                  return
                }
              }
              if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Meta') {
                setIsShiftDown(true)
                setIsModifierDown(true)
                const field = event.currentTarget
                const offset = field.selectionStart
                const wordInfo = getWordAtOffset(field.value, offset)
                if (wordInfo) {
                  setHoveredSymbol(wordInfo.word)
                }
              } else if (event.key === 'Escape' && (hoverHint || hoverDetails)) {
                dismissHint()
              } else if (inlineAction === sourceAction && sourceAction && snippet && event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                event.preventDefault()
                applySourceAction(sourceAction)
              } else if (isJava && event.key === 'Escape' && inlineAction) {
                setImportLine(null)
              } else {
                indent(event)
              }
            }}
            onScroll={(event) => {
              syncScroll(event.currentTarget)
              if (inlineAction) positionInlineAction()
              if (hintTarget || pointerToken.current) dismissHint()
              if (runMenu) setRunMenu(null)
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </div>

        {/* Diagnostics gutter for Java and other validatable files */}
        {isValidatable && (
          <div className="java-diagnostics-gutter" ref={diagnosticsGutter} aria-label="Syntax diagnostics">
            {visibleLines.map((lineData) => {
              const realLine = lineData.realLine
              const items = byLine.get(realLine)
              return (
                <div className="java-diagnostic-row" key={realLine}>
                  {items && (
                    <span
                      className={items.some((item) => item.severity === 'error') ? 'java-diagnostic-error' : 'java-diagnostic-warning'}
                      tabIndex={0}
                      title={items.map(({ severity, message }) => `${severity}: ${message}`).join('\n')}
                      aria-label={`Line ${realLine}. ${items.map(({ severity, message }) => `${severity}: ${message}`).join('. ')}`}
                      onClick={() => jumpToOffset(rawLines.slice(0, realLine - 1).join('\n').length + 1)}
                    >
                      !
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Fallback when no top HUD is present */}
        {!React.isValidElement(editorHud) && cornerActions}
      </div>
    </div>
  )
}
