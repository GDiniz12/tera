import { promises as fs } from 'node:fs'
import { resolve, relative, isAbsolute, dirname, join, normalize } from 'node:path'
import { createHash } from 'node:crypto'
import type { FileDocument, FileEntry } from '../shared/types'
import { buildWslUncPath, isWslPath, parseWslPath } from '../shared/wsl'

export async function resolveCanonicalPath(targetPath: string): Promise<string> {
  try {
    return await fs.realpath(targetPath)
  } catch (error) {
    const parsed = parseWslPath(targetPath)
    if (parsed) {
      const normalized = buildWslUncPath(parsed.distro, parsed.linuxPath)
      await fs.stat(normalized)
      return normalized
    }
    throw error
  }
}

export function isInside(root: string, target: string) {
  const rel = relative(normalize(root), normalize(target))
  return (
    rel === '' ||
    (!rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) &&
      rel !== '..' &&
      !isAbsolute(rel))
  )
}
export async function safePath(root: string, input: string, allowMissing = false): Promise<string> {
  if (
    isAbsolute(input) ||
    input.includes(':') ||
    input
      .split(/[\\/]/)
      .some((s) => s.toLowerCase() === '.git' || (s !== '.' && s !== '..' && /[. ]$/.test(s)))
  )
    throw new Error('Caminho não permitido.')
  const base = await resolveCanonicalPath(root)
  const target = resolve(base, input || '.')
  if (!isInside(base, target)) throw new Error('Caminho fora do projeto.')
  let check = target
  while (true) {
    try {
      const canonical = await resolveCanonicalPath(check)
      if (
        !isInside(base, canonical) ||
        relative(base, canonical)
          .split(/[\\/]/)
          .some((s) => s.toLowerCase() === '.git')
      )
        throw new Error('Link aponta para um caminho não permitido.')
      break
    } catch (error: any) {
      if (!allowMissing || error.code !== 'ENOENT' || check === base) throw error
      const parent = dirname(check)
      if (parent === check || (isWslPath(base) && !isInside(base, parent))) throw error
      check = parent
    }
  }
  return target
}
export function matchesIgnoredPattern(name: string, patterns?: readonly string[]): boolean {
  if (!patterns || patterns.length === 0) return false
  const lower = name.toLowerCase()
  for (const raw of patterns) {
    const pattern = raw.trim().toLowerCase()
    if (!pattern) continue
    if (!pattern.includes('*')) {
      if (lower === pattern) return true
      continue
    }
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    if (new RegExp(`^${escaped}$`).test(lower)) return true
  }
  return false
}
export async function listFiles(
  root: string,
  path: string,
  ignoredPatterns?: readonly string[],
): Promise<FileEntry[]> {
  const target = await safePath(root, path)
  const entries = await fs.readdir(target, { withFileTypes: true })
  return entries
    .filter(
      (e) =>
        e.name !== '.git' &&
        !e.isSymbolicLink() &&
        !matchesIgnoredPattern(e.name, ignoredPatterns),
    )
    .map((e) => ({ name: e.name, path: join(path, e.name), directory: e.isDirectory() }))
    .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
}
export async function searchFiles(
  root: string,
  query: string,
  ignoredPatterns?: readonly string[],
): Promise<FileEntry[]> {
  if (!query.trim()) return []
  const result: FileEntry[] = [],
    queue = ['']
  let visited = 0
  while (queue.length && result.length < 200 && visited++ < 3000) {
    const entries = await listFiles(root, queue.shift()!, ignoredPatterns)
    for (const entry of entries) {
      if (
        entry.directory &&
        !['node_modules', '.git', 'dist', 'out', '.local'].includes(entry.name)
      )
        queue.push(entry.path)
      else if (!entry.directory && entry.name.toLowerCase().includes(query.toLowerCase()))
        result.push(entry)
    }
  }
  return result.slice(0, 200)
}
export async function readFile(root: string, path: string): Promise<FileDocument> {
  const target = await safePath(root, path)
  const stat = await fs.stat(target)
  if (!stat.isFile()) throw new Error('Selecione um arquivo.')
  if (stat.size > 2_000_000) throw new Error('O protótipo suporta arquivos de até 2 MB.')
  const bytes = await fs.readFile(target)
  let text = '',
    binary = bytes.includes(0)
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    binary = true
  }
  return {
    path,
    text: binary ? '' : text,
    binary,
    revision: createHash('sha256').update(bytes).digest('hex'),
  }
}
// Serialize writes from the application; detect external edits before touching a file.
const locks = new Map<string, Promise<unknown>>()
export async function saveFile(root: string, path: string, text: string, revision: string) {
  const target = await safePath(root, path)
  const previous = locks.get(target) ?? Promise.resolve()
  const operation = previous
    .catch(() => {})
    .then(async () => {
      const current = await readFile(root, path)
      if (current.binary || current.revision !== revision)
        throw new Error(
          'CONFLICT: O arquivo mudou no disco. Recarregue ou copie suas edições antes de continuar.',
        )
      await fs.writeFile(target, text, 'utf8')
      return readFile(root, path)
    })
  locks.set(target, operation)
  try {
    return await operation
  } finally {
    if (locks.get(target) === operation) locks.delete(target)
  }
}
