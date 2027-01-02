import type { AttachmentInput } from '../../../shared/types'

export interface SubmittedFileLike {
  filename?: string
  mediaType?: string
  url?: string
}

/**
 * Converte os arquivos submetidos pelo composer em `AttachmentInput[]`.
 * Lança erro se algum arquivo não tiver sido convertido para `data:` URL,
 * impedindo envio silencioso sem o anexo.
 */
export function resolveSubmittedAttachments(files: SubmittedFileLike[]): AttachmentInput[] {
  const attachments: AttachmentInput[] = []
  for (let index = 0; index < files.length; index++) {
    const file = files[index]
    const name = file.filename || `anexo-${index + 1}`
    if (typeof file.url !== 'string' || !file.url.startsWith('data:')) {
      throw new Error(`Não foi possível ler o anexo "${name}". Tente anexá-lo novamente.`)
    }
    attachments.push({
      name,
      mediaType: file.mediaType || 'application/octet-stream',
      dataUrl: file.url,
    })
  }
  return attachments
}
