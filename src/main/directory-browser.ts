import { access, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, normalize, parse, resolve } from 'node:path'
import type { DirectoryEntry, DirectoryListing, DirectoryRoots, DirectoryShortcut } from '../shared/types'
import {
  buildWslHomeShortcutPath,
  buildWslUncPath,
  formatWslDisplayPath,
  parseWslHomeShortcutPath,
  parseWslPath,
} from '../shared/wsl'
import { listWslDistros, resolveWslDistroHomeUncPath } from './wsl'

const WINDOWS_SYSTEM_HIDDEN_DIRS = new Set([
  '$recycle.bin',
  'system volume information',
  'config.msi',
  'recovery',
  'msocache',
])

async function isAccessibleDirectory(targetPath: string): Promise<boolean> {
  try {
    const info = await stat(targetPath)
    return info.isDirectory()
  } catch {
    return false
  }
}

async function detectWindowsDrives(): Promise<DirectoryShortcut[]> {
  if (process.platform !== 'win32') return []
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  const checks = await Promise.all(
    letters.map(async (letter) => {
      const root = `${letter}:\\`
      try {
        await access(root)
        return {
          id: `drive:${letter}`,
          label: `Disco (${letter}:)`,
          path: root,
          kind: 'drive' as const,
        }
      } catch {
        return null
      }
    }),
  )
  return checks.filter((item): item is NonNullable<typeof item> => item !== null)
}

export async function getDirectoryRoots(): Promise<DirectoryRoots> {
  const home = homedir()
  const windows: DirectoryShortcut[] = []

  if (await isAccessibleDirectory(home)) {
    windows.push({
      id: 'home',
      label: 'Usuário',
      path: home,
      kind: 'home',
    })
  }

  const commonDirs: Array<{ id: string; label: string; path: string; kind: 'desktop' | 'documents' }> = [
    { id: 'desktop', label: 'Área de Trabalho', path: join(home, 'Desktop'), kind: 'desktop' },
    { id: 'documents', label: 'Documentos', path: join(home, 'Documents'), kind: 'documents' },
  ]

  const [commonResults, drives, distros] = await Promise.all([
    Promise.all(
      commonDirs.map(async (item) => ((await isAccessibleDirectory(item.path)) ? item : null)),
    ),
    detectWindowsDrives(),
    listWslDistros(),
  ])

  for (const item of commonResults) {
    if (item) windows.push(item)
  }
  windows.push(...drives)

  const wsl: DirectoryShortcut[] = distros.map((distro) => ({
    id: `wsl:${distro.name}`,
    label: distro.name,
    path: buildWslHomeShortcutPath(distro.name),
    kind: 'wsl',
    distro: distro.name,
    isDefault: distro.isDefault,
    state: distro.state,
  }))

  return {
    windows,
    wsl,
    defaultPath: windows[0]?.path ?? home,
  }
}

function computeParentPath(targetPath: string): string | null {
  const wsl = parseWslPath(targetPath)
  if (wsl) {
    if (wsl.linuxPath === '/') return null
    const segments = wsl.linuxPath.split('/').filter(Boolean)
    segments.pop()
    return buildWslUncPath(wsl.distro, segments.length ? `/${segments.join('/')}` : '/')
  }

  const normalized = normalize(targetPath)
  const parsed = parse(normalized)
  if (normalized === parsed.root) return null
  const parent = dirname(normalized)
  return parent && parent !== normalized ? parent : null
}

function normalizeTargetPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  const wsl = parseWslPath(trimmed)
  if (wsl) {
    return buildWslUncPath(wsl.distro, wsl.linuxPath)
  }
  if (/^[A-Za-z]:$/.test(trimmed)) {
    return `${trimmed}\\`
  }
  return resolve(trimmed)
}

export async function listDirectories(
  rawPath: string,
  showHidden = false,
): Promise<DirectoryListing> {
  const shortcutDistro = parseWslHomeShortcutPath(rawPath.trim())
  const resolvedPath = shortcutDistro
    ? await resolveWslDistroHomeUncPath(shortcutDistro)
    : normalizeTargetPath(rawPath)

  let info
  try {
    info = await stat(resolvedPath)
  } catch {
    throw new Error(`Pasta não encontrada ou inacessível: ${resolvedPath}`)
  }

  if (!info.isDirectory()) {
    throw new Error('O caminho informado não é uma pasta.')
  }

  let dirEntries
  try {
    dirEntries = await readdir(resolvedPath, { withFileTypes: true })
  } catch {
    throw new Error(`Sem permissão para listar a pasta: ${resolvedPath}`)
  }

  const wsl = parseWslPath(resolvedPath)
  const entries: DirectoryEntry[] = []

  for (const entry of dirEntries) {
    if (!entry.isDirectory()) continue
    const lower = entry.name.toLowerCase()
    const hidden =
      entry.name.startsWith('.') ||
      (!wsl && process.platform === 'win32' && WINDOWS_SYSTEM_HIDDEN_DIRS.has(lower))

    if (!showHidden && hidden) continue

    const entryPath = wsl
      ? buildWslUncPath(
          wsl.distro,
          wsl.linuxPath === '/' ? `/${entry.name}` : `${wsl.linuxPath}/${entry.name}`,
        )
      : join(resolvedPath, entry.name)

    entries.push({
      name: entry.name,
      path: entryPath,
      hidden,
    })
  }

  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  return {
    path: resolvedPath,
    parentPath: computeParentPath(resolvedPath),
    displayPath: wsl ? formatWslDisplayPath(resolvedPath) : resolvedPath,
    ...(wsl ? { wslDistro: wsl.distro, wslLinuxPath: wsl.linuxPath } : {}),
    entries,
  }
}
