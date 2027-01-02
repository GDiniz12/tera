export function formatRecordingTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function insertDictatedText(
  current: string,
  transcript: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
): { next: string; cursor: number } {
  const clean = transcript.trim()
  if (!clean) {
    const pos = typeof selectionStart === 'number' ? selectionStart : current.length
    return { next: current, cursor: pos }
  }

  const start =
    typeof selectionStart === 'number'
      ? Math.max(0, Math.min(selectionStart, current.length))
      : current.length
  const end =
    typeof selectionEnd === 'number'
      ? Math.max(start, Math.min(selectionEnd, current.length))
      : start

  const before = current.slice(0, start)
  const after = current.slice(end)
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before)
  const needsTrailingSpace = after.length > 0 && !/^\s/.test(after)
  const inserted = `${needsLeadingSpace ? ' ' : ''}${clean}${needsTrailingSpace ? ' ' : ''}`

  return {
    next: `${before}${inserted}${after}`,
    cursor: before.length + (needsLeadingSpace ? 1 : 0) + clean.length,
  }
}

export function float32ToInt16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
    view.setInt16(i * 2, int16, true)
  }

  const CHUNK_SIZE = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + CHUNK_SIZE)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

export function friendlyMicrophoneError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Permissão de microfone negada. Verifique as permissões de microfone do sistema.'
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'Nenhum microfone encontrado neste dispositivo.'
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'O microfone está em uso por outro aplicativo.'
    }
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return 'Não foi possível iniciar o ditado por voz.'
}
