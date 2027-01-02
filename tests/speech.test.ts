import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MODEL_ID,
  SPEECH_MODEL_IDS,
  SpeechService,
  buildWhisperCliArgs,
  cleanTranscript,
  decodePcm16Base64ToFloat32,
  encodeWavPcm16,
  hasSpeechEnergy,
  normalizeAudio,
  normalizeWhisperLanguage,
  parseWhisperJsonOutput,
  preprocessAudio,
  removeDcOffset,
  resampleTo16kHz,
  trimSilence,
  type TranscriberFn,
} from '../src/main/speech'
import { schemas } from '../src/shared/validation'
import {
  float32ToInt16Base64,
  formatRecordingTime,
  insertDictatedText,
} from '../src/renderer/src/lib/dictation'
import type { SpeechEvent } from '../src/shared/types'

function makeTonePcmBase64(sampleRate = 16_000, durationSeconds = 0.5, amplitude = 0.3): string {
  const length = Math.floor(sampleRate * durationSeconds)
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude
  }
  return float32ToInt16Base64(samples)
}

describe('transcrição de voz e validação', () => {
  it('valida payload de áudio no schema IPC', () => {
    const valid = makeTonePcmBase64(16_000, 0.2)
    expect(
      schemas.transcribeAudio.parse({
        pcmBase64: valid,
        sampleRate: 16_000,
        language: 'portuguese',
      }),
    ).toEqual({
      pcmBase64: valid,
      sampleRate: 16_000,
      language: 'portuguese',
    })

    expect(() =>
      schemas.transcribeAudio.parse({
        pcmBase64: 'não-é-base64!!!',
        sampleRate: 16_000,
      }),
    ).toThrow()

    expect(() =>
      schemas.transcribeAudio.parse({
        pcmBase64: valid,
        sampleRate: 2000,
      }),
    ).toThrow()
  })

  it('converte Float32 -> Int16 base64 -> Float32 e reamostra para 16kHz', () => {
    const original = new Float32Array([0, 0.5, -0.5, 0.99, -1])
    const encoded = float32ToInt16Base64(original)
    const decoded = decodePcm16Base64ToFloat32(encoded)
    expect(decoded.length).toBe(original.length)
    for (let i = 0; i < original.length; i++) {
      expect(decoded[i]).toBeCloseTo(original[i], 3)
    }

    const highRate = new Float32Array(48_000)
    const resampled = resampleTo16kHz(highRate, 48_000)
    expect(resampled.length).toBe(16_000)
  })

  it('detecta silêncio e limpa artefatos e alucinações em português da transcrição', () => {
    expect(hasSpeechEnergy(new Float32Array(16_000))).toBe(false)
    expect(hasSpeechEnergy(new Float32Array(200).fill(0.5))).toBe(false)
    expect(hasSpeechEnergy(decodePcm16Base64ToFloat32(makeTonePcmBase64()))).toBe(true)

    expect(cleanTranscript('   Olá   mundo  ')).toBe('Olá mundo')
    expect(cleanTranscript('[BLANK_AUDIO]')).toBe('')
    expect(cleanTranscript('(silêncio)')).toBe('')
    expect(cleanTranscript('Legendas pela comunidade Amara.org')).toBe('')
    expect(cleanTranscript('Obrigado por assistir!')).toBe('')
    expect(cleanTranscript('Inscreva-se no canal.')).toBe('')
    expect(cleanTranscript('[Música] Criar componente de botão (risos)')).toBe(
      'Criar componente de botão',
    )
    expect(cleanTranscript('corrigir o bug, corrigir o bug, corrigir o bug, corrigir o bug')).toBe(
      'corrigir o bug',
    )
  })

  it('remove DC offset, apara silêncio nas pontas e normaliza áudio baixo', () => {
    // 1s silence + 0.5s quiet tone + 1s silence at 16kHz
    const sampleRate = 16_000
    const samples = new Float32Array(Math.floor(sampleRate * 2.5))
    const speechStart = sampleRate
    const speechEnd = Math.floor(sampleRate * 1.5)
    for (let i = speechStart; i < speechEnd; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.08
    }

    // Add DC offset
    const withDc = new Float32Array(samples.length)
    for (let i = 0; i < samples.length; i++) {
      withDc[i] = samples[i] + 0.15
    }

    const centered = removeDcOffset(withDc)
    let mean = 0
    for (let i = 0; i < centered.length; i++) mean += centered[i]
    expect(Math.abs(mean / centered.length)).toBeLessThan(1e-4)

    const trimmed = trimSilence(centered)
    // Should be shorter than original 2.5s (40000 samples) while keeping ~0.5s speech + 0.5s padding
    expect(trimmed.length).toBeLessThan(24_000)
    expect(trimmed.length).toBeGreaterThan(8_000)

    const normalized = normalizeAudio(trimmed)
    let peak = 0
    for (let i = 0; i < normalized.length; i++) {
      const abs = Math.abs(normalized[i])
      if (abs > peak) peak = abs
    }
    expect(peak).toBeGreaterThan(0.75)
    expect(peak).toBeLessThanOrEqual(1)

    const full = preprocessAudio(withDc)
    expect(full.length).toBe(trimmed.length)
  })

  it('codifica WAV PCM16 16kHz, monta argumentos do whisper.cpp e interpreta saída JSON', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1])
    const wav = encodeWavPcm16(samples, 16_000)
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE')
    expect(wav.readUInt16LE(20)).toBe(1) // PCM
    expect(wav.readUInt16LE(22)).toBe(1) // mono
    expect(wav.readUInt32LE(24)).toBe(16_000)
    expect(wav.readUInt16LE(34)).toBe(16) // 16-bit
    expect(wav.readUInt32LE(40)).toBe(samples.length * 2)
    expect(wav.readInt16LE(44)).toBe(0)
    expect(wav.readInt16LE(46)).toBeCloseTo(16384, -1)
    expect(wav.readInt16LE(48)).toBeCloseTo(-16384, -1)

    expect(normalizeWhisperLanguage('portuguese')).toBe('pt')
    expect(normalizeWhisperLanguage('pt-BR')).toBe('pt')
    expect(normalizeWhisperLanguage('english')).toBe('en')
    expect(normalizeWhisperLanguage('auto')).toBe('auto')

    const ptArgs = buildWhisperCliArgs({
      modelPath: 'C:\\models\\ggml-large-v3-turbo-q5_0.bin',
      wavPath: 'C:\\tmp\\in.wav',
      outputPrefix: 'C:\\tmp\\out',
      language: 'portuguese',
      threads: 4,
    })
    expect(ptArgs).toContain('-l')
    expect(ptArgs[ptArgs.indexOf('-l') + 1]).toBe('pt')
    expect(ptArgs).toContain('-bs')
    expect(ptArgs).toContain('-fa')
    expect(ptArgs).toContain('-oj')
    expect(ptArgs).toContain('--prompt')

    const enArgs = buildWhisperCliArgs({
      modelPath: 'C:\\models\\ggml-large-v3-turbo-q5_0.bin',
      wavPath: 'C:\\tmp\\in.wav',
      outputPrefix: 'C:\\tmp\\out',
      language: 'english',
      threads: 4,
    })
    expect(enArgs[enArgs.indexOf('-l') + 1]).toBe('en')
    expect(enArgs).not.toContain('--prompt')

    const parsed = parseWhisperJsonOutput(
      JSON.stringify({
        transcription: [{ text: ' Criar componente ' }, { text: 'com shadcn/ui.' }],
      }),
    )
    expect(cleanTranscript(parsed)).toBe('Criar componente com shadcn/ui.')
  })

  it('usa whisper.cpp ggml-large-v3-turbo-q5_0 por padrão, emite progresso e permite trocar perfil', async () => {
    const events: SpeechEvent[] = []
    const loadedModels: string[] = []
    const transcribeSpy = vi.fn<TranscriberFn>(async () => ({
      text: 'Ajustar layout do cabeçalho',
    }))
    const loaderSpy = vi.fn(async (modelId, _cacheDir, onProgress) => {
      loadedModels.push(modelId)
      onProgress({
        status: 'progress',
        progress: 50,
        loaded: 100,
        total: 200,
        file: 'whisper-bin-x64.zip',
        stage: 'engine',
      })
      onProgress({
        status: 'progress',
        progress: 75,
        loaded: 150,
        total: 200,
        file: 'ggml-large-v3-turbo-q5_0.bin',
        stage: 'model',
      })
      onProgress({ status: 'ready' })
      return transcribeSpy
    })

    const service = new SpeechService('/tmp/tera-test', (event) => events.push(event), {
      loader: loaderSpy,
    })
    expect(service.getModelId()).toBe(DEFAULT_MODEL_ID)
    expect(DEFAULT_MODEL_ID).toBe(SPEECH_MODEL_IDS.turbo)

    await service.transcribe({
      pcmBase64: makeTonePcmBase64(16_000, 0.5),
      sampleRate: 16_000,
      language: 'portuguese',
    })
    expect(transcribeSpy).toHaveBeenLastCalledWith(
      expect.any(Float32Array),
      expect.objectContaining({
        language: 'pt',
        task: 'transcribe',
      }),
    )
    expect(events).toContainEqual({
      type: 'downloading',
      progress: 50,
      file: 'whisper-bin-x64.zip',
      stage: 'engine',
    })
    expect(events).toContainEqual({
      type: 'downloading',
      progress: 75,
      file: 'ggml-large-v3-turbo-q5_0.bin',
      stage: 'model',
    })

    // Switching profile reloads new model
    service.setModelProfile('small')
    expect(service.getModelId()).toBe(SPEECH_MODEL_IDS.small)
    await service.transcribe({ pcmBase64: makeTonePcmBase64(16_000, 0.5), sampleRate: 16_000 })
    expect(loadedModels).toEqual([SPEECH_MODEL_IDS.turbo, SPEECH_MODEL_IDS.small])
  })

  it('carrega o modelo sob demanda, emite progresso, reutiliza cache e permite retry após erro', async () => {
    const events: SpeechEvent[] = []
    let failFirst = true
    const transcribeSpy = vi.fn(async () => ({ text: '  Criar componente de botão  ' }))
    const loaderSpy = vi.fn(async (_modelId, _cacheDir, onProgress) => {
      if (failFirst) {
        failFirst = false
        throw new Error('sem rede')
      }
      onProgress({ status: 'progress', progress: 42.4, file: 'encoder.onnx' })
      onProgress({ status: 'ready' })
      return transcribeSpy
    })

    const service = new SpeechService('/tmp/tera-test', (event) => events.push(event), {
      loader: loaderSpy,
    })

    // Silêncio não deve carregar o modelo
    const silentBase64 = float32ToInt16Base64(new Float32Array(16_000))
    expect(await service.transcribe({ pcmBase64: silentBase64, sampleRate: 16_000 })).toEqual({
      text: '',
    })
    expect(loaderSpy).not.toHaveBeenCalled()

    const tone = makeTonePcmBase64()

    // Primeira tentativa falha e libera retry
    await expect(service.transcribe({ pcmBase64: tone, sampleRate: 16_000 })).rejects.toThrow(
      'sem rede',
    )

    // Segunda tentativa carrega modelo e transcreve
    const first = await service.transcribe({ pcmBase64: tone, sampleRate: 16_000 })
    expect(first).toEqual({ text: 'Criar componente de botão' })

    // Terceira tentativa reutiliza o modelo carregado
    const second = await service.transcribe({ pcmBase64: tone, sampleRate: 16_000 })
    expect(second).toEqual({ text: 'Criar componente de botão' })

    expect(loaderSpy).toHaveBeenCalledTimes(2)
    expect(transcribeSpy).toHaveBeenCalledTimes(2)
    expect(events).toContainEqual({ type: 'downloading', progress: 42, file: 'encoder.onnx' })
    expect(events).toContainEqual({ type: 'transcribing' })
    expect(events).toContainEqual({ type: 'ready' })
  })

  it('insere texto ditado respeitando cursor, seleção e espaços', () => {
    expect(insertDictatedText('', 'olá mundo')).toEqual({ next: 'olá mundo', cursor: 9 })
    expect(insertDictatedText('corrigir', 'o bug')).toEqual({
      next: 'corrigir o bug',
      cursor: 14,
    })
    expect(insertDictatedText('corrigir ', 'o bug')).toEqual({
      next: 'corrigir o bug',
      cursor: 14,
    })
    expect(insertDictatedText('olá mundo', 'novo', 4, 9)).toEqual({
      next: 'olá novo',
      cursor: 8,
    })
    expect(insertDictatedText('início fim', 'meio', 7, 7)).toEqual({
      next: 'início meio fim',
      cursor: 11,
    })
    expect(formatRecordingTime(0)).toBe('0:00')
    expect(formatRecordingTime(65)).toBe('1:05')
  })
})
