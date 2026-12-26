import type { ApprovalDiffFile } from './types'

export type DiffLineKind = 'context' | 'added' | 'removed'

export interface DiffSpan {
  text: string
  changed?: boolean
}

export interface DiffLine {
  kind: DiffLineKind
  content: string
  oldLine?: number
  newLine?: number
  spans?: DiffSpan[]
}

export interface DiffHunk {
  header: string
  oldStart: number
  newStart: number
  lines: DiffLine[]
}

export interface SplitDiffRow {
  left?: DiffLine
  right?: DiffLine
}

export interface ParsedDiffFile {
  path: string
  changeType: 'create' | 'modify' | 'delete'
  additions: number
  deletions: number
  hunks: DiffHunk[]
  isSnippet?: boolean
}

export interface ParsedUnifiedDiff {
  files: ParsedDiffFile[]
  untracked: string[]
}

const MAX_LCS_CELLS = 2_000_000
const MAX_INLINE_DIFF_LENGTH = 400

function splitLines(text: string): string[] {
  if (!text) return []
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines
}

function tokenizeInline(line: string): string[] {
  return line.match(/\s+|[A-Za-z0-9_]+|./g) ?? []
}

function mergeSpans(spans: DiffSpan[]): DiffSpan[] {
  const merged: DiffSpan[] = []
  for (const span of spans) {
    if (!span.text) continue
    const prev = merged[merged.length - 1]
    if (prev && Boolean(prev.changed) === Boolean(span.changed)) {
      prev.text += span.text
    } else {
      merged.push({ ...span })
    }
  }
  return merged
}

function computeInlineSpans(
  oldLine: string,
  newLine: string,
): { oldSpans?: DiffSpan[]; newSpans?: DiffSpan[] } {
  if (
    !oldLine ||
    !newLine ||
    oldLine.length > MAX_INLINE_DIFF_LENGTH ||
    newLine.length > MAX_INLINE_DIFF_LENGTH
  ) {
    return {}
  }
  const a = tokenizeInline(oldLine)
  const b = tokenizeInline(newLine)
  if (a.length * b.length > 60_000) return {}

  const n = a.length
  const m = b.length
  const dp = new Uint16Array((n + 1) * (m + 1))
  const width = m + 1
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1
      } else {
        const down = dp[(i + 1) * width + j]
        const right = dp[i * width + (j + 1)]
        dp[i * width + j] = down >= right ? down : right
      }
    }
  }

  const lcsLength = dp[0]
  if (lcsLength === 0 || lcsLength / Math.max(n, m) < 0.25) {
    return {}
  }

  const oldSpans: DiffSpan[] = []
  const newSpans: DiffSpan[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      oldSpans.push({ text: a[i], changed: false })
      newSpans.push({ text: b[j], changed: false })
      i++
      j++
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      oldSpans.push({ text: a[i], changed: true })
      i++
    } else {
      newSpans.push({ text: b[j], changed: true })
      j++
    }
  }
  while (i < n) {
    oldSpans.push({ text: a[i++], changed: true })
  }
  while (j < m) {
    newSpans.push({ text: b[j++], changed: true })
  }

  return {
    oldSpans: mergeSpans(oldSpans),
    newSpans: mergeSpans(newSpans),
  }
}

function attachInlineHighlights(lines: DiffLine[]): DiffLine[] {
  const result = lines.map((line) => ({ ...line }))
  let i = 0
  while (i < result.length) {
    if (result[i].kind !== 'removed') {
      i++
      continue
    }
    const removedStart = i
    while (i < result.length && result[i].kind === 'removed') i++
    const addedStart = i
    while (i < result.length && result[i].kind === 'added') i++
    const removedCount = addedStart - removedStart
    const addedCount = i - addedStart
    const pairs = Math.min(removedCount, addedCount)
    for (let k = 0; k < pairs; k++) {
      const rem = result[removedStart + k]
      const add = result[addedStart + k]
      const { oldSpans, newSpans } = computeInlineSpans(rem.content, add.content)
      if (oldSpans) rem.spans = oldSpans
      if (newSpans) add.spans = newSpans
    }
  }
  return result
}

interface RawOp {
  kind: DiffLineKind
  content: string
  oldLine?: number
  newLine?: number
}

function computeLineOps(oldLines: string[], newLines: string[], startLine = 1): RawOp[] {
  let prefix = 0
  const minLen = Math.min(oldLines.length, newLines.length)
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++
  }

  let suffix = 0
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++
  }

  const ops: RawOp[] = []
  for (let i = 0; i < prefix; i++) {
    ops.push({
      kind: 'context',
      content: oldLines[i],
      oldLine: startLine + i,
      newLine: startLine + i,
    })
  }

  const oldMid = oldLines.slice(prefix, oldLines.length - suffix)
  const newMid = newLines.slice(prefix, newLines.length - suffix)
  const n = oldMid.length
  const m = newMid.length

  let oldNum = startLine + prefix
  let newNum = startLine + prefix

  if (n === 0) {
    for (const line of newMid) {
      ops.push({ kind: 'added', content: line, newLine: newNum++ })
    }
  } else if (m === 0) {
    for (const line of oldMid) {
      ops.push({ kind: 'removed', content: line, oldLine: oldNum++ })
    }
  } else if (n * m > MAX_LCS_CELLS) {
    for (const line of oldMid) {
      ops.push({ kind: 'removed', content: line, oldLine: oldNum++ })
    }
    for (const line of newMid) {
      ops.push({ kind: 'added', content: line, newLine: newNum++ })
    }
  } else {
    const width = m + 1
    const dp = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (oldMid[i] === newMid[j]) {
          dp[i * width + j] = dp[(i + 1) * width + (j + 1)] + 1
        } else {
          const down = dp[(i + 1) * width + j]
          const right = dp[i * width + (j + 1)]
          dp[i * width + j] = down >= right ? down : right
        }
      }
    }

    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (oldMid[i] === newMid[j]) {
        ops.push({ kind: 'context', content: oldMid[i], oldLine: oldNum++, newLine: newNum++ })
        i++
        j++
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        ops.push({ kind: 'removed', content: oldMid[i], oldLine: oldNum++ })
        i++
      } else {
        ops.push({ kind: 'added', content: newMid[j], newLine: newNum++ })
        j++
      }
    }
    while (i < n) {
      ops.push({ kind: 'removed', content: oldMid[i++], oldLine: oldNum++ })
    }
    while (j < m) {
      ops.push({ kind: 'added', content: newMid[j++], newLine: newNum++ })
    }
  }

  for (let i = 0; i < suffix; i++) {
    const idx = oldLines.length - suffix + i
    ops.push({
      kind: 'context',
      content: oldLines[idx],
      oldLine: oldNum++,
      newLine: newNum++,
    })
  }

  return ops
}

export function computeDiffFromTexts(
  oldText: string,
  newText: string,
  options?: { startLine?: number; contextLines?: number },
): DiffHunk[] {
  const startLine = options?.startLine && options.startLine > 0 ? options.startLine : 1
  const contextLines = options?.contextLines ?? 3
  const oldLines = splitLines(oldText)
  const newLines = splitLines(newText)
  const ops = computeLineOps(oldLines, newLines, startLine)

  const changeIndices: number[] = []
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].kind !== 'context') changeIndices.push(i)
  }
  if (changeIndices.length === 0) return []

  const ranges: Array<[number, number]> = []
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines)
    const end = Math.min(ops.length - 1, idx + contextLines)
    const last = ranges[ranges.length - 1]
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end)
    } else {
      ranges.push([start, end])
    }
  }

  return ranges.map(([start, end]) => {
    const slice = attachInlineHighlights(ops.slice(start, end + 1))
    const firstOld = slice.find((line) => line.oldLine !== undefined)?.oldLine ?? startLine
    const firstNew = slice.find((line) => line.newLine !== undefined)?.newLine ?? startLine
    const oldCount = slice.filter((line) => line.kind !== 'added').length
    const newCount = slice.filter((line) => line.kind !== 'removed').length
    return {
      header: `@@ -${firstOld},${oldCount} +${firstNew},${newCount} @@`,
      oldStart: firstOld,
      newStart: firstNew,
      lines: slice,
    }
  })
}

function cleanDiffPath(raw: string): string {
  const trimmed = raw.trim().replace(/^"(.*)"$/, '$1')
  if (trimmed === '/dev/null') return ''
  return trimmed.replace(/^[ab]\//, '')
}

function parseCodexPatch(patch: string): ParsedDiffFile[] {
  const lines = patch.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const files: ParsedDiffFile[] = []
  let current: ParsedDiffFile | null = null
  let currentHunk: DiffHunk | null = null
  let oldLine = 1
  let newLine = 1

  const flushHunk = () => {
    if (current && currentHunk && currentHunk.lines.length > 0) {
      currentHunk.lines = attachInlineHighlights(currentHunk.lines)
      current.hunks.push(currentHunk)
    }
    currentHunk = null
  }

  const flushFile = () => {
    flushHunk()
    if (current) files.push(current)
    current = null
  }

  for (const line of lines) {
    if (line.startsWith('*** Begin Patch') || line.startsWith('*** End Patch')) continue
    const fileMatch = line.match(/^\*\*\* (Add|Update|Delete) File:\s*(.+)$/)
    if (fileMatch) {
      flushFile()
      const op = fileMatch[1]
      const filePath = fileMatch[2].trim()
      current = {
        path: filePath,
        changeType: op === 'Add' ? 'create' : op === 'Delete' ? 'delete' : 'modify',
        additions: 0,
        deletions: 0,
        hunks: [],
      }
      oldLine = 1
      newLine = 1
      continue
    }
    if (line.startsWith('*** Move to:')) {
      if (current) current.path = line.slice('*** Move to:'.length).trim()
      continue
    }
    if (!current) continue
    if (line.startsWith('@@')) {
      flushHunk()
      currentHunk = {
        header: line,
        oldStart: oldLine,
        newStart: newLine,
        lines: [],
      }
      continue
    }
    if (!currentHunk) {
      currentHunk = {
        header: '@@',
        oldStart: oldLine,
        newStart: newLine,
        lines: [],
      }
    }
    if (line.startsWith('+')) {
      current.additions++
      currentHunk.lines.push({ kind: 'added', content: line.slice(1), newLine: newLine++ })
    } else if (line.startsWith('-')) {
      current.deletions++
      currentHunk.lines.push({ kind: 'removed', content: line.slice(1), oldLine: oldLine++ })
    } else if (line.startsWith(' ')) {
      currentHunk.lines.push({
        kind: 'context',
        content: line.slice(1),
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }
  flushFile()
  return files
}

export function parseUnifiedDiff(patch: string, fallbackPath?: string): ParsedUnifiedDiff {
  if (!patch.trim()) return { files: [], untracked: [] }

  const untrackedMarker = '\nArquivos novos (não rastreados):\n'
  let mainPatch = patch
  let untracked: string[] = []
  const markerIndex = patch.indexOf(untrackedMarker)
  if (markerIndex !== -1) {
    mainPatch = patch.slice(0, markerIndex)
    untracked = patch
      .slice(markerIndex + untrackedMarker.length)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  } else if (patch.startsWith('Arquivos novos (não rastreados):\n')) {
    untracked = patch
      .slice('Arquivos novos (não rastreados):\n'.length)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    return { files: [], untracked }
  }

  if (
    mainPatch.includes('*** Begin Patch') ||
    /^\*\*\* (Add|Update|Delete) File:/m.test(mainPatch)
  ) {
    return { files: parseCodexPatch(mainPatch), untracked }
  }

  const lines = mainPatch.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const files: ParsedDiffFile[] = []
  let current: ParsedDiffFile | null = null
  let currentHunk: DiffHunk | null = null
  let oldLine = 1
  let newLine = 1

  const flushHunk = () => {
    if (current && currentHunk) {
      currentHunk.lines = attachInlineHighlights(currentHunk.lines)
      current.hunks.push(currentHunk)
    }
    currentHunk = null
  }

  const flushFile = () => {
    flushHunk()
    if (current) files.push(current)
    current = null
  }

  const ensureFile = (path?: string) => {
    if (!current) {
      current = {
        path: path || fallbackPath || 'arquivo',
        changeType: 'modify',
        additions: 0,
        deletions: 0,
        hunks: [],
      }
    }
    return current
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (line.startsWith('diff --git ')) {
      flushFile()
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/)
      current = {
        path: match ? match[2] : fallbackPath || 'arquivo',
        changeType: 'modify',
        additions: 0,
        deletions: 0,
        hunks: [],
      }
      continue
    }

    if (line.startsWith('new file mode ')) {
      ensureFile().changeType = 'create'
      continue
    }
    if (line.startsWith('deleted file mode ')) {
      ensureFile().changeType = 'delete'
      continue
    }
    if (line.startsWith('index ') || line.startsWith('similarity index ') || line.startsWith('rename ')) {
      continue
    }

    if (line.startsWith('--- ') && !currentHunk) {
      const oldPath = cleanDiffPath(line.slice(4))
      const file = ensureFile(oldPath || fallbackPath)
      if (!oldPath) file.changeType = 'create'
      else if (!file.path || file.path === 'arquivo') file.path = oldPath
      continue
    }

    if (line.startsWith('+++ ') && !currentHunk) {
      const newPath = cleanDiffPath(line.slice(4))
      const file = ensureFile(newPath || fallbackPath)
      if (!newPath) file.changeType = 'delete'
      else file.path = newPath
      continue
    }

    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/)
    if (hunkMatch) {
      ensureFile()
      flushHunk()
      oldLine = Number(hunkMatch[1])
      newLine = Number(hunkMatch[2])
      currentHunk = {
        header: line,
        oldStart: oldLine,
        newStart: newLine,
        lines: [],
      }
      continue
    }

    if (!currentHunk) continue

    if (line.startsWith('\\ No newline at end of file')) {
      continue
    }

    if (line.startsWith('+')) {
      current!.additions++
      currentHunk.lines.push({ kind: 'added', content: line.slice(1), newLine: newLine++ })
    } else if (line.startsWith('-')) {
      current!.deletions++
      currentHunk.lines.push({ kind: 'removed', content: line.slice(1), oldLine: oldLine++ })
    } else if (line.startsWith(' ')) {
      currentHunk.lines.push({
        kind: 'context',
        content: line.slice(1),
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }

  flushFile()
  return { files, untracked }
}

export function buildParsedDiffFiles(diffs: ApprovalDiffFile[]): ParsedDiffFile[] {
  const result: ParsedDiffFile[] = []
  for (const item of diffs) {
    if (item.patch && (/^@@ /m.test(item.patch) || /^--- /m.test(item.patch) || /^\*\*\* (Add|Update|Delete) File:/m.test(item.patch))) {
      const parsed = parseUnifiedDiff(item.patch, item.path)
      if (parsed.files.length > 0) {
        for (const file of parsed.files) {
          result.push({
            ...file,
            path: file.path === 'arquivo' ? item.path : file.path,
            changeType: item.changeType || file.changeType,
          })
        }
        continue
      }
    }

    const oldText = item.oldText ?? ''
    const newText = item.newText ?? ''
    const hunks = computeDiffFromTexts(oldText, newText, {
      startLine: item.startLine,
      contextLines: 3,
    })
    let additions = 0
    let deletions = 0
    for (const hunk of hunks) {
      for (const line of hunk.lines) {
        if (line.kind === 'added') additions++
        else if (line.kind === 'removed') deletions++
      }
    }
    result.push({
      path: item.path,
      changeType: item.changeType,
      additions,
      deletions,
      hunks,
      isSnippet: item.startLine !== undefined && item.startLine > 1,
    })
  }
  return result
}

export function buildSplitRows(hunk: DiffHunk): SplitDiffRow[] {
  const rows: SplitDiffRow[] = []
  const lines = hunk.lines
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.kind === 'context') {
      rows.push({ left: line, right: line })
      i++
      continue
    }
    const removed: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'removed') {
      removed.push(lines[i++])
    }
    const added: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'added') {
      added.push(lines[i++])
    }
    const maxLen = Math.max(removed.length, added.length)
    for (let k = 0; k < maxLen; k++) {
      rows.push({ left: removed[k], right: added[k] })
    }
  }
  return rows
}
