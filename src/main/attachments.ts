import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { AttachmentInput, RunAttachment } from '../shared/types'

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
export const MAX_INLINE_TEXT_BYTES = 100 * 1024

export interface ResolvedAttachment extends RunAttachment {
  absolutePath: string
}

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.jsonl',
  '.csv',
  '.tsv',
  '.xml',
  '.svg',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.less',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.cs',
  '.c',
  '.cpp',
  '.cc',
  '.h',
  '.hpp',
  '.php',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.bat',
  '.cmd',
  '.sql',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.log',
  '.env',
  '.gitignore',
  '.dockerfile',
])

const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/sql',
  'application/x-sh',
  'image/svg+xml',
])

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'application/json': '.json',
  'text/csv': '.csv',
}

export function isImageAttachment(mediaType: string): boolean {
  return mediaType.toLowerCase().startsWith('image/') && mediaType.toLowerCase() !== 'image/svg+xml'
}

export function isTextAttachment(mediaType: string, name: string): boolean {
  const mime = mediaType.toLowerCase().split(';')[0].trim()
  if (mime.startsWith('text/') || TEXT_MIME_TYPES.has(mime)) return true
  const ext = extname(name).toLowerCase()
  return Boolean(ext && TEXT_EXTENSIONS.has(ext))
}

export function sanitizeAttachmentName(rawName: string, mediaType: string): string {
  const leaf = basename(rawName.replaceAll('\\', '/')).trim()
  let withoutControls = ''
  for (let i = 0; i < leaf.length; i++) {
    const code = leaf.charCodeAt(i)
    withoutControls += code < 32 || code === 127 ? '_' : leaf[i]
  }
  const cleaned = withoutControls
    .replaceAll(/[<>:"/\\|?*]/g, '_')
    .replaceAll(/\s+/g, ' ')
    .trim()
  const safeBase = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'anexo'
  const existingExt = extname(safeBase)
  const inferredExt =
    existingExt || MIME_TO_EXT[mediaType.toLowerCase().split(';')[0].trim()] || ''
  const stem = existingExt ? safeBase.slice(0, -existingExt.length) : safeBase
  const trimmedStem = (stem || 'anexo').slice(0, 80)
  return `${trimmedStem}${inferredExt}`
}

function parseDataUrl(dataUrl: string, fallbackMediaType: string): {
  mediaType: string
  buffer: Buffer
} {
  const match = /^data:([^;,]*);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl)
  if (!match) {
    throw new Error('Formato de anexo inválido.')
  }
  const declaredMime = match[1]?.trim() || ''
  const mediaType = declaredMime || fallbackMediaType.trim() || 'application/octet-stream'
  const base64 = match[2].replaceAll(/\s+/g, '')
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.byteLength === 0) {
    throw new Error('Não é possível enviar um arquivo vazio.')
  }
  if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `O arquivo excede o limite de ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB.`,
    )
  }
  return { mediaType, buffer }
}

function attachmentsDirForRun(dataDir: string, runId: string): string {
  if (!runId || /[\\/]/.test(runId) || runId === '.' || runId === '..') {
    throw new Error('Identificador de execução inválido.')
  }
  const root = resolve(dataDir, 'attachments')
  const target = resolve(root, runId)
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Diretório de anexos inválido.')
  }
  return target
}

export async function saveAttachments(
  dataDir: string,
  runId: string,
  inputs: AttachmentInput[],
): Promise<ResolvedAttachment[]> {
  if (!inputs.length) return []
  const dir = attachmentsDirForRun(dataDir, runId)
  await fs.mkdir(dir, { recursive: true })
  const saved: ResolvedAttachment[] = []
  for (const input of inputs) {
    const { mediaType, buffer } = parseDataUrl(input.dataUrl, input.mediaType)
    const id = randomUUID()
    const displayName = sanitizeAttachmentName(input.name, mediaType)
    const storedName = `${id}-${displayName}`
    const absolutePath = join(dir, storedName)
    await fs.writeFile(absolutePath, buffer, { flag: 'wx' })
    saved.push({
      id,
      name: displayName,
      mediaType,
      size: buffer.byteLength,
      storedName,
      absolutePath,
    })
  }
  return saved
}

export function resolveAttachmentPath(
  dataDir: string,
  runId: string,
  attachment: Pick<RunAttachment, 'storedName'>,
): string {
  if (
    !attachment.storedName ||
    /[\\/]/.test(attachment.storedName) ||
    attachment.storedName === '.' ||
    attachment.storedName === '..'
  ) {
    throw new Error('Nome de anexo inválido.')
  }
  const dir = attachmentsDirForRun(dataDir, runId)
  const target = resolve(dir, attachment.storedName)
  const rel = relative(dir, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || /[\\/]/.test(rel)) {
    throw new Error('Acesso ao anexo fora do diretório permitido.')
  }
  return target
}

export async function readAttachmentDataUrl(
  dataDir: string,
  runId: string,
  attachment: RunAttachment,
): Promise<string> {
  const filePath = resolveAttachmentPath(dataDir, runId, attachment)
  const buffer = await fs.readFile(filePath)
  const mime = attachment.mediaType || 'application/octet-stream'
  return `data:${mime};base64,${buffer.toString('base64')}`
}

export async function readAttachmentBase64(absolutePath: string): Promise<string> {
  const buffer = await fs.readFile(absolutePath)
  return buffer.toString('base64')
}

export async function readAttachmentTextPreview(
  absolutePath: string,
  size: number,
  mediaType: string,
  name: string,
): Promise<string | null> {
  if (size > MAX_INLINE_TEXT_BYTES || !isTextAttachment(mediaType, name)) {
    return null
  }
  const buffer = await fs.readFile(absolutePath)
  if (buffer.includes(0)) return null
  return buffer.toString('utf8')
}

export function stripAbsolutePath(attachment: ResolvedAttachment): RunAttachment {
  const { absolutePath: _ignored, ...stored } = attachment
  void _ignored
  return stored
}

export async function deleteAttachmentFile(
  dataDir: string,
  runId: string,
  attachment: Pick<RunAttachment, 'storedName'>,
): Promise<void> {
  try {
    const filePath = resolveAttachmentPath(dataDir, runId, attachment)
    await fs.unlink(filePath)
  } catch {
    // Best-effort cleanup for removed queued attachments.
  }
}
