import { promises as fs } from 'node:fs'
import { basename, isAbsolute, relative } from 'node:path'
import type { ApprovalDiffFile, ApprovalKind } from '../../shared/types'
import { parseUnifiedDiff } from '../../shared/diff'
import { isInside, safePath } from '../files'

const MAX_READ_SIZE = 500_000

function toPosix(value: string): string {
  return value.replace(/\\/g, '/')
}

export function normalizeDisplayPath(worktree: string, rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed) return 'arquivo'
  if (isAbsolute(trimmed)) {
    const rel = relative(worktree, trimmed)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
      return toPosix(rel)
    }
    return toPosix(trimmed)
  }
  return toPosix(trimmed).replace(/^\.\//, '')
}

async function readWorkspaceFile(worktree: string, rawPath: string): Promise<string | undefined> {
  if (!rawPath || !worktree) return undefined
  try {
    let relPath = rawPath.trim()
    if (isAbsolute(relPath)) {
      if (!isInside(worktree, relPath)) return undefined
      relPath = relative(worktree, relPath)
    }
    if (!relPath || relPath.startsWith('..')) return undefined
    const target = await safePath(worktree, relPath)
    const stat = await fs.stat(target)
    if (!stat.isFile() || stat.size > MAX_READ_SIZE) return undefined
    const bytes = await fs.readFile(target)
    if (bytes.includes(0)) return undefined
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function mapChangeType(raw: unknown): 'create' | 'modify' | 'delete' {
  const value =
    typeof raw === 'string'
      ? raw.toLowerCase()
      : typeof (raw as { type?: unknown })?.type === 'string'
        ? String((raw as { type?: unknown }).type).toLowerCase()
        : ''
  if (value.includes('add') || value.includes('create') || value.includes('new')) return 'create'
  if (value.includes('del') || value.includes('remove')) return 'delete'
  return 'modify'
}

function editApprovalTitle(diffs: ApprovalDiffFile[], fallback: string): string {
  if (diffs.length === 0) return fallback
  if (diffs.length === 1) {
    const file = diffs[0]
    const name = basename(file.path) || file.path
    if (file.changeType === 'create') return `Permissão para criar ${name}`
    if (file.changeType === 'delete') return `Permissão para excluir ${name}`
    return `Permissão para editar ${name}`
  }
  return `Permissão para alterar ${diffs.length} arquivos`
}

function firstString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'string') return value
  }
  return undefined
}

function firstNumber(obj: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = obj[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return undefined
}

function extractDiffsFromPatchString(worktree: string, patch: string, fallbackPath?: string): ApprovalDiffFile[] {
  const parsed = parseUnifiedDiff(patch, fallbackPath)
  if (parsed.files.length > 0) {
    return parsed.files.map((file) => ({
      path: normalizeDisplayPath(worktree, file.path),
      changeType: file.changeType,
      patch: parsed.files.length === 1 ? patch : undefined,
      ...(parsed.files.length > 1 ? buildPatchFromParsedHunks(file) : {}),
    }))
  }
  return []
}

function buildPatchFromParsedHunks(file: {
  path: string
  changeType: 'create' | 'modify' | 'delete'
  hunks: Array<{ header: string; lines: Array<{ kind: 'context' | 'added' | 'removed'; content: string }> }>
}): { patch: string } {
  const lines: string[] = [
    `--- ${file.changeType === 'create' ? '/dev/null' : `a/${file.path}`}`,
    `+++ ${file.changeType === 'delete' ? '/dev/null' : `b/${file.path}`}`,
  ]
  for (const hunk of file.hunks) {
    lines.push(hunk.header)
    for (const line of hunk.lines) {
      const prefix = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '
      lines.push(`${prefix}${line.content}`)
    }
  }
  return { patch: lines.join('\n') }
}

export async function extractCodexFileChangeApproval(
  worktree: string,
  params: Record<string, unknown> | undefined,
  trackedItem?: Record<string, unknown>,
): Promise<{ title: string; detail: string; kind: ApprovalKind; diffs: ApprovalDiffFile[] }> {
  const p = params ?? {}
  const diffs: ApprovalDiffFile[] = []

  const rawChanges = p.changes ?? trackedItem?.changes
  if (Array.isArray(rawChanges)) {
    for (const entry of rawChanges) {
      if (!entry || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      const rawPath = firstString(item, ['path', 'filePath', 'file'])
      if (!rawPath) continue
      const path = normalizeDisplayPath(worktree, rawPath)
      const changeType = mapChangeType(item.kind ?? item.type ?? item.action)
      const patch = firstString(item, ['diff', 'unified_diff', 'unifiedDiff', 'patch'])
      const oldText = firstString(item, ['oldContent', 'oldText', 'original', 'before'])
      const newText = firstString(item, ['newContent', 'newText', 'content', 'after'])
      if (patch) {
        diffs.push({ path, changeType, patch })
      } else if (oldText !== undefined || newText !== undefined) {
        const resolvedOld =
          oldText ?? (changeType === 'create' ? '' : ((await readWorkspaceFile(worktree, rawPath)) ?? ''))
        diffs.push({
          path,
          changeType,
          oldText: resolvedOld,
          newText: newText ?? '',
        })
      } else {
        diffs.push({ path, changeType, oldText: '', newText: '' })
      }
    }
  } else if (rawChanges && typeof rawChanges === 'object') {
    for (const [rawPath, value] of Object.entries(rawChanges as Record<string, unknown>)) {
      const path = normalizeDisplayPath(worktree, rawPath)
      if (typeof value === 'string') {
        diffs.push({ path, changeType: 'modify', patch: value })
        continue
      }
      if (!value || typeof value !== 'object') continue
      const item = value as Record<string, unknown>
      const changeType = mapChangeType(item.kind ?? item.type)
      const patch = firstString(item, ['diff', 'unified_diff', 'unifiedDiff', 'patch'])
      const oldText = firstString(item, ['oldContent', 'oldText', 'original', 'before'])
      const newText = firstString(item, ['newContent', 'newText', 'content', 'after'])
      if (patch) {
        diffs.push({ path, changeType, patch })
      } else if (oldText !== undefined || newText !== undefined) {
        const resolvedOld =
          oldText ?? (changeType === 'create' ? '' : ((await readWorkspaceFile(worktree, rawPath)) ?? ''))
        diffs.push({ path, changeType, oldText: resolvedOld, newText: newText ?? '' })
      }
    }
  }

  if (diffs.length === 0) {
    const rawPatch =
      firstString(p, ['diff', 'patch', 'unified_diff']) ??
      (trackedItem ? firstString(trackedItem, ['diff', 'patch', 'unified_diff']) : undefined)
    if (rawPatch) {
      diffs.push(...extractDiffsFromPatchString(worktree, rawPatch))
    }
  }

  const detail = [
    firstString(p, ['reason']),
    diffs.length === 0 ? firstString(p, ['grantRoot', 'cwd']) : undefined,
  ]
    .filter(Boolean)
    .join('\n')

  return {
    title: editApprovalTitle(diffs, 'Permissão para alterar arquivos'),
    detail,
    kind: 'edit',
    diffs,
  }
}

export async function extractAcpPermissionApproval(
  worktree: string,
  toolCall: Record<string, unknown> | undefined,
  trackedToolCall?: Record<string, unknown>,
): Promise<{
  title: string
  detail: string
  kind: ApprovalKind
  command?: string
  diffs: ApprovalDiffFile[]
}> {
  const merged: Record<string, unknown> = {
    ...(trackedToolCall ?? {}),
    ...(toolCall ?? {}),
  }

  const contentList = Array.isArray(toolCall?.content)
    ? toolCall.content
    : Array.isArray(trackedToolCall?.content)
      ? trackedToolCall.content
      : []

  const diffs: ApprovalDiffFile[] = []

  // 1. Official ACP Diff content blocks: { type: 'diff', path, oldText?, newText }
  for (const item of contentList) {
    if (!item || typeof item !== 'object') continue
    const block = item as Record<string, unknown>
    if (block.type !== 'diff') continue
    const rawPath = firstString(block, ['path'])
    if (!rawPath) continue
    const oldText = typeof block.oldText === 'string' ? block.oldText : undefined
    const newText = typeof block.newText === 'string' ? block.newText : ''
    const changeType: 'create' | 'modify' | 'delete' =
      oldText === undefined || oldText === ''
        ? 'create'
        : newText === ''
          ? 'delete'
          : 'modify'
    diffs.push({
      path: normalizeDisplayPath(worktree, rawPath),
      changeType,
      oldText: oldText ?? '',
      newText,
    })
  }

  // 2. Fallback: extract diffs from rawInput
  const rawInput =
    merged.rawInput && typeof merged.rawInput === 'object'
      ? (merged.rawInput as Record<string, unknown>)
      : {}

  if (diffs.length === 0 && Object.keys(rawInput).length > 0) {
    const rawPatch = firstString(rawInput, ['diff', 'patch', 'unified_diff'])
    const rawPath =
      firstString(rawInput, [
        'TargetFile',
        'target_file',
        'file_path',
        'filePath',
        'path',
        'Path',
        'file',
      ]) ??
      (Array.isArray(merged.locations) &&
      merged.locations[0] &&
      typeof (merged.locations[0] as Record<string, unknown>).path === 'string'
        ? String((merged.locations[0] as Record<string, unknown>).path)
        : undefined)

    if (rawPatch) {
      diffs.push(
        ...extractDiffsFromPatchString(
          worktree,
          rawPatch,
          rawPath ? normalizeDisplayPath(worktree, rawPath) : undefined,
        ),
      )
    }

    // Multi-chunk replacements (e.g., multi_replace_file_content)
    const rawChunks = rawInput.ReplacementChunks ?? rawInput.edits ?? rawInput.changes
    if (diffs.length === 0 && rawPath && Array.isArray(rawChunks) && rawChunks.length > 0) {
      const displayPath = normalizeDisplayPath(worktree, rawPath)
      const existing = await readWorkspaceFile(worktree, rawPath)
      if (existing !== undefined) {
        let updated = existing
        let allApplied = true
        for (const chunk of rawChunks) {
          if (!chunk || typeof chunk !== 'object') {
            allApplied = false
            break
          }
          const c = chunk as Record<string, unknown>
          const target = firstString(c, ['TargetContent', 'old_string', 'oldString', 'oldText'])
          const replacement = firstString(c, [
            'ReplacementContent',
            'new_string',
            'newString',
            'newText',
          ])
          if (target === undefined || replacement === undefined || !updated.includes(target)) {
            allApplied = false
            break
          }
          updated = updated.replace(target, replacement)
        }
        if (allApplied && updated !== existing) {
          diffs.push({
            path: displayPath,
            changeType: 'modify',
            oldText: existing,
            newText: updated,
          })
        }
      }
      if (diffs.length === 0) {
        for (const chunk of rawChunks) {
          if (!chunk || typeof chunk !== 'object') continue
          const c = chunk as Record<string, unknown>
          const target = firstString(c, ['TargetContent', 'old_string', 'oldString', 'oldText'])
          const replacement = firstString(c, [
            'ReplacementContent',
            'new_string',
            'newString',
            'newText',
          ])
          if (target !== undefined || replacement !== undefined) {
            diffs.push({
              path: displayPath,
              changeType: 'modify',
              oldText: target ?? '',
              newText: replacement ?? '',
              startLine: firstNumber(c, ['StartLine', 'startLine', 'line']),
            })
          }
        }
      }
    }

    // Single targeted replacement (e.g., replace_file_content, edit_file)
    if (diffs.length === 0 && rawPath) {
      const target = firstString(rawInput, [
        'TargetContent',
        'targetContent',
        'old_string',
        'oldString',
        'oldText',
        'original',
        'before',
      ])
      const replacement = firstString(rawInput, [
        'ReplacementContent',
        'replacementContent',
        'new_string',
        'newString',
        'newText',
        'modified',
        'after',
      ])
      if (target !== undefined && replacement !== undefined) {
        const displayPath = normalizeDisplayPath(worktree, rawPath)
        const existing = await readWorkspaceFile(worktree, rawPath)
        if (existing !== undefined && target.length > 0 && existing.includes(target)) {
          diffs.push({
            path: displayPath,
            changeType: 'modify',
            oldText: existing,
            newText: existing.replace(target, replacement),
          })
        } else {
          diffs.push({
            path: displayPath,
            changeType: target === '' ? 'create' : replacement === '' ? 'delete' : 'modify',
            oldText: target,
            newText: replacement,
            startLine: firstNumber(rawInput, ['StartLine', 'startLine', 'line']),
          })
        }
      }
    }

    // Full file write (e.g., write_to_file, write_file)
    if (diffs.length === 0 && rawPath) {
      const fullContent = firstString(rawInput, [
        'CodeContent',
        'codeContent',
        'content',
        'new_content',
        'text',
      ])
      if (fullContent !== undefined) {
        const displayPath = normalizeDisplayPath(worktree, rawPath)
        const existing = await readWorkspaceFile(worktree, rawPath)
        diffs.push({
          path: displayPath,
          changeType: existing === undefined ? 'create' : 'modify',
          oldText: existing ?? '',
          newText: fullContent,
        })
      }
    }
  }

  const rawKind = typeof merged.kind === 'string' ? merged.kind.toLowerCase() : ''
  const commandText = firstString(rawInput, ['CommandLine', 'command', 'cmd'])

  let kind: ApprovalKind = 'tool'
  if (diffs.length > 0 || rawKind === 'edit' || rawKind === 'delete') {
    kind = 'edit'
  } else if (rawKind === 'execute' || commandText) {
    kind = 'command'
  }

  const fallbackTitle =
    (typeof merged.title === 'string' && merged.title.trim()) || 'Permissão do Antigravity'
  const title =
    diffs.length > 0 && fallbackTitle === 'Permissão do Antigravity'
      ? editApprovalTitle(diffs, fallbackTitle)
      : fallbackTitle

  let detail = ''
  if (diffs.length > 0) {
    detail = firstString(rawInput, ['Description', 'description', 'reason']) ?? ''
  } else if (kind === 'command' && commandText) {
    const cwd = firstString(rawInput, ['Cwd', 'cwd'])
    detail = [commandText, cwd ? `Diretório: ${cwd}` : undefined].filter(Boolean).join('\n')
  } else if (Object.keys(rawInput).length > 0) {
    detail = JSON.stringify(rawInput, null, 2)
  }

  return { title, detail, kind, ...(commandText ? { command: commandText } : {}), diffs }
}
