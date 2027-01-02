import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, promises as fs } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import type { SpeechEvent, SpeechModelProfile } from '../shared/types'

const execFileAsync = promisify(execFile)

const TARGET_SAMPLE_RATE = 16_000
const MIN_AUDIO_SAMPLES = 1_600 // 0.1s at 16kHz
const SILENCE_RMS_THRESHOLD = 0.0005
const TRIM_FRAME_SAMPLES = 320 // 20ms at 16kHz
const TRIM_PADDING_SAMPLES = 4_000 // 250ms padding around detected speech
const TRIM_MIN_FRAME_RMS = 0.0015
const TRIM_RELATIVE_THRESHOLD = 0.08
const TARGET_PEAK_AMPLITUDE = 0.9
const MAX_NORMALIZE_GAIN = 10

const WHISPER_CPP_WIN_X64_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip'

const PT_BR_INITIAL_PROMPT =
  'Transcrição em português brasileiro sobre desenvolvimento de software, código, TypeScript, React, API, bug, commit e pull request.'

export interface SpeechModelSpec {
  profile: SpeechModelProfile
  id: string
  fileName: string
  url: string
}

export const SPEECH_MODELS: Record<SpeechModelProfile, SpeechModelSpec> = {
  turbo: {
    profile: 'turbo',
    id: 'ggml-large-v3-turbo-q5_0',
    fileName: 'ggml-large-v3-turbo-q5_0.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
  },
  small: {
    profile: 'small',
    id: 'ggml-small-q5_1',
    fileName: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
  },
}

export const SPEECH_MODEL_IDS: Record<SpeechModelProfile, string> = {
  turbo: SPEECH_MODELS.turbo.id,
  small: SPEECH_MODELS.small.id,
}

export const DEFAULT_SPEECH_MODEL: SpeechModelProfile = 'turbo'
export const DEFAULT_MODEL_ID = SPEECH_MODEL_IDS[DEFAULT_SPEECH_MODEL]

const ARTIFACT_ONLY_PATTERNS = [/^\[[^\]]*\]$/, /^\([^)]*\)$/, /^♪+$/]

const INLINE_NON_SPEECH_PATTERNS = [
  /\[(?:m[uú]sica|aplausos|risos|sil[eê]ncio|inaud[ií]vel|blank_audio|music|applause|laughter|silence|noise|sound|cheering)[^\]]*\]/gi,
  /\((?:m[uú]sica|aplausos|risos|sil[eê]ncio|inaud[ií]vel|music|applause|laughter|silence|noise|sound)[^)]*\)/gi,
  /♪[^♪]*♪?/g,
]

const HALLUCINATION_ONLY_PATTERNS = [
  /^legendas\s+pela\s+comunidade\s+amara\.?org[.!?]*$/i,
  /^legendad[oa]\s+por\b.*$/i,
  /^legendas\s+por\b.*$/i,
  /^subt[ií]tulos\s+realizados\s+por\b.*$/i,
  /^(?:muito\s+)?obrigad[oa]\s+por\s+assistir(?:\s+ao\s+v[ií]deo)?[.!?]*$/i,
  /^(?:se\s+)?inscreva(?:-se)?\s+no\s+canal[.!?]*$/i,
  /^curta\s+e\s+compartilhe[.!?]*$/i,
  /^amara\.?org[.!?]*$/i,
]

export function decodePcm16Base64ToFloat32(pcmBase64: string): Float32Array {
  const raw = Buffer.from(pcmBase64, 'base64')
  const sampleCount = Math.floor(raw.byteLength / 2)
  const samples = new Float32Array(sampleCount)
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = raw.readInt16LE(i * 2) / 32768
  }
  return samples
}

export function encodeWavPcm16(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Buffer {
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
  const blockAlign = (numChannels * bitsPerSample) / 8
  const dataSize = samples.length * 2
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16) // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20) // PCM audio format
  buffer.writeUInt16LE(numChannels, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(byteRate, 28)
  buffer.writeUInt16LE(blockAlign, 32)
  buffer.writeUInt16LE(bitsPerSample, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
    buffer.writeInt16LE(int16, 44 + i * 2)
  }

  return buffer
}

export function resampleTo16kHz(samples: Float32Array, sampleRate: number): Float32Array {
  if (sampleRate === TARGET_SAMPLE_RATE || samples.length === 0) return samples
  const ratio = sampleRate / TARGET_SAMPLE_RATE
  const targetLength = Math.max(1, Math.round(samples.length / ratio))
  const output = new Float32Array(targetLength)
  for (let i = 0; i < targetLength; i++) {
    const sourceIndex = i * ratio
    const low = Math.floor(sourceIndex)
    const high = Math.min(low + 1, samples.length - 1)
    const weight = sourceIndex - low
    output[i] = samples[low] * (1 - weight) + samples[high] * weight
  }
  return output
}

export function hasSpeechEnergy(samples: Float32Array): boolean {
  if (samples.length < MIN_AUDIO_SAMPLES) return false
  let sumSquares = 0
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i]
    sumSquares += value * value
  }
  const rms = Math.sqrt(sumSquares / samples.length)
  return rms >= SILENCE_RMS_THRESHOLD
}

export function removeDcOffset(samples: Float32Array): Float32Array {
  if (samples.length === 0) return samples
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i]
  }
  const mean = sum / samples.length
  if (Math.abs(mean) < 1e-6) return samples
  const output = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    output[i] = Math.max(-1, Math.min(1, samples[i] - mean))
  }
  return output
}

export function trimSilence(samples: Float32Array): Float32Array {
  if (samples.length < TRIM_FRAME_SAMPLES) return samples

  const frameCount = Math.floor(samples.length / TRIM_FRAME_SAMPLES)
  const frameRms = new Float32Array(frameCount)
  let peakFrameRms = 0

  for (let f = 0; f < frameCount; f++) {
    const start = f * TRIM_FRAME_SAMPLES
    let sumSquares = 0
    for (let i = 0; i < TRIM_FRAME_SAMPLES; i++) {
      const value = samples[start + i]
      sumSquares += value * value
    }
    const rms = Math.sqrt(sumSquares / TRIM_FRAME_SAMPLES)
    frameRms[f] = rms
    if (rms > peakFrameRms) peakFrameRms = rms
  }

  if (peakFrameRms < TRIM_MIN_FRAME_RMS) {
    return samples
  }

  const threshold = Math.max(TRIM_MIN_FRAME_RMS, peakFrameRms * TRIM_RELATIVE_THRESHOLD)
  let firstActive = -1
  let lastActive = -1

  for (let f = 0; f < frameCount; f++) {
    if (frameRms[f] >= threshold) {
      if (firstActive === -1) firstActive = f
      lastActive = f
    }
  }

  if (firstActive === -1 || lastActive === -1) {
    return samples
  }

  const startSample = Math.max(0, firstActive * TRIM_FRAME_SAMPLES - TRIM_PADDING_SAMPLES)
  const endSample = Math.min(
    samples.length,
    (lastActive + 1) * TRIM_FRAME_SAMPLES + TRIM_PADDING_SAMPLES,
  )
  return samples.subarray(startSample, endSample)
}

export function normalizeAudio(samples: Float32Array): Float32Array {
  if (samples.length === 0) return samples
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i])
    if (abs > peak) peak = abs
  }
  if (peak < 1e-4 || peak >= TARGET_PEAK_AMPLITUDE) return samples

  const gain = Math.min(MAX_NORMALIZE_GAIN, TARGET_PEAK_AMPLITUDE / peak)
  if (gain <= 1.05) return samples

  const output = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    output[i] = Math.max(-1, Math.min(1, samples[i] * gain))
  }
  return output
}

export function preprocessAudio(samples: Float32Array): Float32Array {
  const centered = removeDcOffset(samples)
  const trimmed = trimSilence(centered)
  return normalizeAudio(trimmed)
}

function collapseRepetitiveLoops(text: string): string {
  // Collapse a 1-6 word phrase repeated 4 or more times consecutively (typical Whisper loop)
  return text.replace(
    /\b((?:\p{L}|\p{N})+(?:[\s,]+(?:\p{L}|\p{N})+){0,5})(?:[\s,.!?]+\1){3,}/giu,
    '$1',
  )
}

export function cleanTranscript(raw: string): string {
  let cleaned = raw
  for (const pattern of INLINE_NON_SPEECH_PATTERNS) {
    cleaned = cleaned.replace(pattern, ' ')
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  if (ARTIFACT_ONLY_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return ''
  }
  if (HALLUCINATION_ONLY_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return ''
  }
  cleaned = collapseRepetitiveLoops(cleaned).replace(/\s+/g, ' ').trim()
  return cleaned
}

export function normalizeWhisperLanguage(language?: string): string {
  const normalized = (language ?? 'pt').trim().toLowerCase()
  if (!normalized || normalized === 'portuguese' || normalized === 'pt-br' || normalized === 'pt-pt') {
    return 'pt'
  }
  if (normalized === 'english' || normalized === 'en-us' || normalized === 'en-gb') {
    return 'en'
  }
  if (normalized === 'spanish' || normalized === 'es-es' || normalized === 'es-419') {
    return 'es'
  }
  if (normalized === 'auto') {
    return 'auto'
  }
  return normalized.slice(0, 2)
}

export function buildWhisperCliArgs(options: {
  modelPath: string
  wavPath: string
  outputPrefix: string
  language?: string
  threads?: number
}): string[] {
  const lang = normalizeWhisperLanguage(options.language)
  const threads = options.threads ?? Math.max(2, Math.min(8, cpus().length || 4))
  const args = [
    '-m',
    options.modelPath,
    '-f',
    options.wavPath,
    '-l',
    lang,
    '-t',
    String(threads),
    '-bs',
    '5',
    '-bo',
    '5',
    '-fa',
    '-nt',
    '-np',
    '-oj',
    '-of',
    options.outputPrefix,
  ]
  if (lang === 'pt') {
    args.push('--prompt', PT_BR_INITIAL_PROMPT)
  }
  return args
}

export function parseWhisperJsonOutput(rawJson: string): string {
  const parsed = JSON.parse(rawJson) as {
    transcription?: Array<{ text?: string }>
    text?: string
  }
  if (Array.isArray(parsed.transcription)) {
    return parsed.transcription.map((segment) => segment.text ?? '').join(' ')
  }
  return parsed.text ?? ''
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(targetPath)
    return stat.isFile() && stat.size > 0
  } catch {
    return false
  }
}

async function findFileRecursive(rootDir: string, names: string[]): Promise<string | null> {
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  let entries
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    const fullPath = join(rootDir, entry.name)
    if (entry.isFile() && wanted.has(entry.name.toLowerCase())) {
      return fullPath
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const nested = await findFileRecursive(join(rootDir, entry.name), names)
      if (nested) return nested
    }
  }
  return null
}

async function downloadFileWithProgress(
  url: string,
  destPath: string,
  onProgress: (info: { progress: number; loaded: number; total: number }) => void,
): Promise<void> {
  await fs.mkdir(dirname(destPath), { recursive: true })
  const partPath = `${destPath}.${randomUUID()}.part`
  try {
    const response = await fetch(url, { redirect: 'follow' })
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status} ao baixar ${url}`)
    }
    const total = Number(response.headers.get('content-length') ?? '0')
    let loaded = 0
    let lastReported = -1

    const nodeStream = Readable.fromWeb(
      response.body as unknown as import('node:stream/web').ReadableStream,
    )
    const writer = createWriteStream(partPath)

    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        loaded += chunk.byteLength
        if (total > 0) {
          const progress = Math.max(0, Math.min(100, Math.round((loaded / total) * 100)))
          if (progress !== lastReported) {
            lastReported = progress
            onProgress({ progress, loaded, total })
          }
        }
      })
      nodeStream.on('error', reject)
      writer.on('error', reject)
      writer.on('finish', resolve)
      nodeStream.pipe(writer)
    })

    await fs.rename(partPath, destPath)
    onProgress({ progress: 100, loaded, total: total || loaded })
  } catch (error) {
    await fs.rm(partPath, { force: true }).catch(() => undefined)
    throw error
  }
}

async function resolveSystemWhisperCli(): Promise<string | null> {
  const candidates =
    process.platform === 'win32'
      ? ['whisper-cli.exe', 'whisper-cli']
      : ['whisper-cli', 'whisper-cpp']
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ['--help'], { windowsHide: true, timeout: 5_000 })
      return candidate
    } catch {
      // not on PATH
    }
  }
  return null
}

async function ensureWhisperCppBinary(
  cacheDir: string,
  onProgress: (info: TranscriberProgressInfo) => void,
): Promise<string> {
  const binDir = join(cacheDir, 'whisper-cpp', 'bin')
  const binaryNames =
    process.platform === 'win32' ? ['whisper-cli.exe', 'main.exe'] : ['whisper-cli', 'main']

  const existing = await findFileRecursive(binDir, binaryNames)
  if (existing) return existing

  const systemCli = await resolveSystemWhisperCli()
  if (systemCli) return systemCli

  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error(
      'whisper-cli não encontrado no sistema. Instale o whisper.cpp (ex.: brew install whisper-cpp) para usar o ditado por voz.',
    )
  }

  const zipPath = join(cacheDir, 'whisper-cpp', 'whisper-bin-x64.zip')
  await downloadFileWithProgress(WHISPER_CPP_WIN_X64_URL, zipPath, ({ progress, loaded, total }) => {
    onProgress({
      status: 'progress',
      progress,
      loaded,
      total,
      file: 'whisper-bin-x64.zip',
      stage: 'engine',
    })
  })

  await fs.mkdir(binDir, { recursive: true })
  try {
    await execFileAsync('tar.exe', ['-xf', zipPath, '-C', binDir], {
      windowsHide: true,
      timeout: 60_000,
    })
  } finally {
    await fs.rm(zipPath, { force: true }).catch(() => undefined)
  }

  const extracted = await findFileRecursive(binDir, binaryNames)
  if (!extracted) {
    throw new Error('Não foi possível localizar whisper-cli.exe após extrair o pacote do whisper.cpp.')
  }
  return extracted
}

async function ensureWhisperCppModel(
  spec: SpeechModelSpec,
  cacheDir: string,
  onProgress: (info: TranscriberProgressInfo) => void,
): Promise<string> {
  const modelPath = join(cacheDir, 'whisper-cpp', 'models', spec.fileName)
  if (await fileExists(modelPath)) {
    return modelPath
  }

  await downloadFileWithProgress(spec.url, modelPath, ({ progress, loaded, total }) => {
    onProgress({
      status: 'progress',
      progress,
      loaded,
      total,
      file: spec.fileName,
      stage: 'model',
    })
  })

  return modelPath
}

export type TranscriberOptions = {
  language: string
  task: 'transcribe'
}

export type TranscriberFn = (
  audio: Float32Array,
  options: TranscriberOptions,
) => Promise<{ text?: string } | { text?: string }[]>

export interface TranscriberProgressInfo {
  status?: string
  progress?: number
  loaded?: number
  total?: number
  file?: string
  stage?: 'engine' | 'model'
}

export type TranscriberLoader = (
  modelId: string,
  cacheDir: string,
  onProgress: (info: TranscriberProgressInfo) => void,
) => Promise<TranscriberFn>

async function defaultTranscriberLoader(
  modelId: string,
  cacheDir: string,
  onProgress: (info: TranscriberProgressInfo) => void,
): Promise<TranscriberFn> {
  const spec =
    Object.values(SPEECH_MODELS).find((entry) => entry.id === modelId) ?? SPEECH_MODELS.turbo

  const cliPath = await ensureWhisperCppBinary(cacheDir, onProgress)
  const modelPath = await ensureWhisperCppModel(spec, cacheDir, onProgress)
  onProgress({ status: 'ready' })

  const tmpDir = join(cacheDir, 'whisper-cpp', 'tmp')
  await fs.mkdir(tmpDir, { recursive: true })

  return async (audio, options) => {
    const id = randomUUID()
    const wavPath = join(tmpDir, `${id}.wav`)
    const outputPrefix = join(tmpDir, `${id}-out`)
    const jsonPath = `${outputPrefix}.json`

    try {
      await fs.writeFile(wavPath, encodeWavPcm16(audio, TARGET_SAMPLE_RATE))
      const args = buildWhisperCliArgs({
        modelPath,
        wavPath,
        outputPrefix,
        language: options.language,
      })

      const { stdout } = await execFileAsync(cliPath, args, {
        cwd: dirname(cliPath),
        windowsHide: true,
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
      })

      if (await fileExists(jsonPath)) {
        const rawJson = await fs.readFile(jsonPath, 'utf8')
        return { text: parseWhisperJsonOutput(rawJson) }
      }
      return { text: stdout }
    } finally {
      await Promise.all([
        fs.rm(wavPath, { force: true }).catch(() => undefined),
        fs.rm(jsonPath, { force: true }).catch(() => undefined),
      ])
    }
  }
}

export class SpeechService {
  private readonly cacheDir: string
  private readonly emit: (event: SpeechEvent) => void
  private modelId: string
  private readonly loader: TranscriberLoader
  private transcriberPromise: Promise<TranscriberFn> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    userDataDir: string,
    emit: (event: SpeechEvent) => void,
    options?: {
      modelId?: string
      modelProfile?: SpeechModelProfile
      loader?: TranscriberLoader
    },
  ) {
    this.cacheDir = join(userDataDir, 'speech-models')
    this.emit = emit
    this.modelId =
      options?.modelId ??
      SPEECH_MODEL_IDS[options?.modelProfile ?? DEFAULT_SPEECH_MODEL] ??
      DEFAULT_MODEL_ID
    this.loader = options?.loader ?? defaultTranscriberLoader
  }

  setModelProfile(profile: SpeechModelProfile) {
    const nextModelId = SPEECH_MODEL_IDS[profile] ?? DEFAULT_MODEL_ID
    if (nextModelId === this.modelId) return
    this.modelId = nextModelId
    this.transcriberPromise = null
  }

  getModelId(): string {
    return this.modelId
  }

  private getTranscriber(): Promise<TranscriberFn> {
    if (!this.transcriberPromise) {
      const targetModelId = this.modelId
      this.emit({ type: 'loading' })
      this.transcriberPromise = this.loader(targetModelId, this.cacheDir, (info) => {
        if (targetModelId !== this.modelId) return
        if (info.status === 'progress' && typeof info.progress === 'number') {
          this.emit({
            type: 'downloading',
            progress: Math.max(0, Math.min(100, Math.round(info.progress))),
            file: info.file,
            ...(info.stage ? { stage: info.stage } : {}),
          })
        } else if (info.status === 'ready') {
          this.emit({ type: 'ready' })
        }
      }).catch((error) => {
        if (targetModelId === this.modelId) {
          this.transcriberPromise = null
        }
        throw error
      })
    }
    return this.transcriberPromise
  }

  async transcribe(input: {
    pcmBase64: string
    sampleRate: number
    language?: string
  }): Promise<{ text: string }> {
    const run = async (): Promise<{ text: string }> => {
      const decoded = decodePcm16Base64ToFloat32(input.pcmBase64)
      const resampled = resampleTo16kHz(decoded, input.sampleRate)
      if (!hasSpeechEnergy(resampled)) {
        return { text: '' }
      }
      const audio = preprocessAudio(resampled)
      if (!hasSpeechEnergy(audio)) {
        return { text: '' }
      }

      try {
        const transcriber = await this.getTranscriber()
        this.emit({ type: 'transcribing' })
        const result = await transcriber(audio, {
          language: normalizeWhisperLanguage(input.language),
          task: 'transcribe',
        })
        const rawText = Array.isArray(result)
          ? result.map((part) => part.text ?? '').join(' ')
          : (result?.text ?? '')
        this.emit({ type: 'ready' })
        return { text: cleanTranscript(rawText) }
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Não foi possível transcrever o áudio.'
        this.emit({ type: 'error', message })
        throw new Error(`Falha na transcrição de voz: ${message}`, { cause: error })
      }
    }

    const task = this.queue.then(run, run)
    this.queue = task.then(
      () => undefined,
      () => undefined,
    )
    return task
  }
}
