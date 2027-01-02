import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { float32ToInt16Base64, friendlyMicrophoneError } from '@/lib/dictation'
import type { SpeechEvent } from '../../../shared/types'

export type DictationStatus = 'idle' | 'recording' | 'transcribing'

const TARGET_SAMPLE_RATE = 16_000
const MAX_RECORDING_SECONDS = 300
const STOP_TAIL_DELAY_MS = 180
const RECORDER_AUDIO_BITRATE = 128_000
const BAR_COUNT = 12
const IDLE_LEVELS = Array.from({ length: BAR_COUNT }, () => 0.15)

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type))
}

async function blobTo16kHzMonoFloat32(blob: Blob): Promise<Float32Array> {
  const buffer = await blob.arrayBuffer()
  const decodeContext = new AudioContext()
  try {
    const decoded = await decodeContext.decodeAudioData(buffer.slice(0))
    const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE))
    const offline = new OfflineAudioContext(1, targetLength, TARGET_SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start(0)
    const rendered = await offline.startRendering()
    return rendered.getChannelData(0)
  } finally {
    await decodeContext.close().catch(() => undefined)
  }
}

export function useVoiceDictation({
  onTranscript,
  language = 'portuguese',
}: {
  onTranscript: (text: string) => void
  language?: string
}) {
  const [status, setStatus] = useState<DictationStatus>('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [levels, setLevels] = useState<number[]>(IDLE_LEVELS)
  const [statusText, setStatusText] = useState('Transcrevendo…')

  const onTranscriptRef = useRef(onTranscript)
  onTranscriptRef.current = onTranscript

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const rafRef = useRef<number | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const stopDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stoppingRef = useRef(false)
  const cancelledRef = useRef(false)
  const mountedRef = useRef(true)

  const supported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (stopDelayRef.current !== null) {
      clearTimeout(stopDelayRef.current)
      stopDelayRef.current = null
    }
    stoppingRef.current = false
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined)
      audioContextRef.current = null
    }
    recorderRef.current = null
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const off = window.tera?.onSpeechEvent?.((event: SpeechEvent) => {
      if (!mountedRef.current) return
      if (event.type === 'downloading') {
        if (event.stage === 'engine') {
          setStatusText(`Baixando whisper.cpp… ${event.progress}%`)
        } else {
          setStatusText(`Baixando modelo de voz… ${event.progress}%`)
        }
      } else if (event.type === 'loading') {
        setStatusText('Preparando whisper.cpp…')
      } else if (event.type === 'transcribing') {
        setStatusText('Transcrevendo…')
      }
    })
    return () => {
      mountedRef.current = false
      cancelledRef.current = true
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop()
        } catch {
          // ignore cleanup stop errors
        }
      }
      cleanupMedia()
      off?.()
    }
  }, [cleanupMedia])

  const stop = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive' || stoppingRef.current) return
    stoppingRef.current = true
    cancelledRef.current = false
    setStatus('transcribing')
    setStatusText('Transcrevendo…')
    stopDelayRef.current = setTimeout(() => {
      stopDelayRef.current = null
      const activeRecorder = recorderRef.current
      if (activeRecorder && activeRecorder.state !== 'inactive') {
        activeRecorder.stop()
      }
    }, STOP_TAIL_DELAY_MS)
  }, [])

  const cancel = useCallback(() => {
    cancelledRef.current = true
    if (stopDelayRef.current !== null) {
      clearTimeout(stopDelayRef.current)
      stopDelayRef.current = null
    }
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop()
    }
    cleanupMedia()
    chunksRef.current = []
    setElapsedSeconds(0)
    setLevels(IDLE_LEVELS)
    setStatus('idle')
  }, [cleanupMedia])

  useEffect(() => {
    if (status !== 'recording') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        cancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cancel, status])

  const start = useCallback(async () => {
    if (!supported) {
      toast.error('Captura de microfone indisponível neste ambiente.')
      return
    }
    if (status !== 'idle') return

    cancelledRef.current = false
    chunksRef.current = []

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })

      if (!mountedRef.current || cancelledRef.current) {
        for (const track of stream.getTracks()) track.stop()
        return
      }

      streamRef.current = stream

      const audioContext = new AudioContext()
      audioContextRef.current = audioContext
      const source = audioContext.createMediaStreamSource(stream)
      const analyser = audioContext.createAnalyser()
      analyser.fftSize = 64
      analyser.smoothingTimeConstant = 0.72
      source.connect(analyser)

      const frequencyData = new Uint8Array(analyser.frequencyBinCount)
      const sampleLevels = () => {
        analyser.getByteFrequencyData(frequencyData)
        const next: number[] = []
        const step = Math.max(1, Math.floor(frequencyData.length / BAR_COUNT))
        for (let i = 0; i < BAR_COUNT; i++) {
          const raw = frequencyData[Math.min(i * step, frequencyData.length - 1)] ?? 0
          next.push(Math.max(0.15, Math.min(1, raw / 200)))
        }
        setLevels(next)
        rafRef.current = requestAnimationFrame(sampleLevels)
      }
      rafRef.current = requestAnimationFrame(sampleLevels)

      const mimeType = pickRecorderMimeType()
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: RECORDER_AUDIO_BITRATE,
        ...(mimeType ? { mimeType } : {}),
      }
      const recorder = new MediaRecorder(stream, recorderOptions)
      recorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current
        const recordedChunks = chunksRef.current
        chunksRef.current = []
        cleanupMedia()
        setLevels(IDLE_LEVELS)

        if (wasCancelled || !mountedRef.current) {
          setElapsedSeconds(0)
          setStatus('idle')
          return
        }

        const blob = new Blob(recordedChunks, { type: recorder.mimeType || 'audio/webm' })
        if (blob.size === 0) {
          setElapsedSeconds(0)
          setStatus('idle')
          return
        }

        setStatus('transcribing')
        setStatusText('Transcrevendo…')

        void (async () => {
          try {
            const samples = await blobTo16kHzMonoFloat32(blob)
            const pcmBase64 = float32ToInt16Base64(samples)
            const result = await window.tera.call('transcribeAudio', {
              pcmBase64,
              sampleRate: TARGET_SAMPLE_RATE,
              language,
            })
            if (!mountedRef.current) return
            const text = result.text.trim()
            if (text) {
              onTranscriptRef.current(text)
            } else {
              toast.info('Nenhuma fala detectada.')
            }
          } catch (error) {
            if (mountedRef.current) {
              toast.error(friendlyMicrophoneError(error))
            }
          } finally {
            if (mountedRef.current) {
              setElapsedSeconds(0)
              setStatus('idle')
            }
          }
        })()
      }

      recorder.start()
      setElapsedSeconds(0)
      setStatus('recording')

      const startedAt = Date.now()
      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000)
        setElapsedSeconds(secs)
        if (secs >= MAX_RECORDING_SECONDS) {
          stop()
        }
      }, 250)
    } catch (error) {
      cleanupMedia()
      setStatus('idle')
      toast.error(friendlyMicrophoneError(error))
    }
  }, [cleanupMedia, language, status, stop, supported])

  return {
    supported,
    status,
    elapsedSeconds,
    levels,
    statusText,
    start,
    stop,
    cancel,
  }
}
