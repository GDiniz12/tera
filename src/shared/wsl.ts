export interface ParsedWslPath {
  distro: string
  linuxPath: string
  host: 'wsl.localhost' | 'wsl$'
}

const WSL_UNC_PATTERN = /^[/\\]{2}(wsl\.localhost|wsl\$)[/\\]([^/\\]+)(?:[/\\](.*))?$/i
const WSL_HOME_PREFIX = 'wsl-home:'

export function parseWslPath(filePath: string): ParsedWslPath | null {
  const trimmed = filePath.trim()
  if (!trimmed) return null
  const match = WSL_UNC_PATTERN.exec(trimmed)
  if (!match) return null
  const host = match[1].toLowerCase() === 'wsl$' ? 'wsl$' : 'wsl.localhost'
  const distro = match[2]
  const rest = (match[3] ?? '').replace(/\\+/g, '/').replace(/^\/+|\/+$/g, '')
  return {
    distro,
    linuxPath: rest ? `/${rest}` : '/',
    host,
  }
}

export function isWslPath(filePath: string): boolean {
  return parseWslPath(filePath) !== null
}

export function isUncPath(filePath: string): boolean {
  const trimmed = filePath.trim()
  return trimmed.startsWith('\\\\') || trimmed.startsWith('//')
}

export function buildWslUncPath(distro: string, linuxPath = '/'): string {
  const cleanDistro = distro.trim()
  const segments = linuxPath
    .replace(/\\+/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
  if (segments.length === 0) {
    return `\\\\wsl.localhost\\${cleanDistro}`
  }
  return `\\\\wsl.localhost\\${cleanDistro}\\${segments.join('\\')}`
}

export function formatWslDisplayPath(filePath: string): string {
  const parsed = parseWslPath(filePath)
  if (!parsed) return filePath
  return `WSL (${parsed.distro}): ${parsed.linuxPath}`
}

export function buildWslProfileId(distro: string): string {
  return `wsl:${distro}`
}

export function parseWslProfileId(profileId: string): string | null {
  if (!profileId.startsWith('wsl:')) return null
  const distro = profileId.slice(4).trim()
  return distro || null
}

export function buildWslHomeShortcutPath(distro: string): string {
  return `${WSL_HOME_PREFIX}${distro}`
}

export function parseWslHomeShortcutPath(value: string): string | null {
  if (!value.startsWith(WSL_HOME_PREFIX)) return null
  const distro = value.slice(WSL_HOME_PREFIX.length).trim()
  return distro || null
}
