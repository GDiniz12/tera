import { useId } from 'react'
import { Mic } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { Settings as SettingsType, SpeechModelProfile } from '../../../../../shared/types'

export function SpeechTab({
  values,
  setValues,
  saving,
  save,
}: {
  values: SettingsType
  setValues: React.Dispatch<React.SetStateAction<SettingsType>>
  saving: boolean
  save: (nextValues?: SettingsType) => Promise<void>
}) {
  const formId = useId()

  async function selectSpeechModel(speechModel: SpeechModelProfile) {
    const next: SettingsType = {
      ...values,
      speechModel,
      speech: values.speech ? { ...values.speech, model: speechModel } : undefined,
    }
    setValues(next)
    await save(next)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Voz e Ditado</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Usa o motor open-source <span className="font-medium text-foreground">whisper.cpp</span>{' '}
          localmente no seu computador, otimizado para português brasileiro e termos técnicos.
        </p>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted">
                <Mic className="size-5 text-muted-foreground" />
              </div>
              <div>
                <CardTitle>Modelo do whisper.cpp</CardTitle>
                <CardDescription className="mt-1">
                  O binário oficial do whisper.cpp e o modelo GGML são baixados sob demanda na
                  primeira utilização e mantidos em cache local.
                </CardDescription>
              </div>
            </div>
            <Badge variant="secondary">pt-BR</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <RadioGroup
            value={values.speech?.model ?? values.speechModel ?? 'turbo'}
            onValueChange={(value) => {
              if (value === 'turbo' || value === 'small') {
                void selectSpeechModel(value)
              }
            }}
            disabled={saving}
            className="gap-3"
          >
            <label
              htmlFor={`${formId}-speech-turbo`}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors hover:bg-muted/40"
            >
              <RadioGroupItem id={`${formId}-speech-turbo`} value="turbo" className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">Whisper Large v3 Turbo (GGML Q5_0)</span>
                  <Badge variant="secondary">Recomendado</Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  Alta precisão em português brasileiro, pontuação natural, beam search e termos
                  técnicos em inglês (~574 MB na primeira vez).
                </span>
              </div>
            </label>
            <label
              htmlFor={`${formId}-speech-small`}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors hover:bg-muted/40"
            >
              <RadioGroupItem id={`${formId}-speech-small`} value="small" className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">Whisper Small (GGML Q5_1)</span>
                  <Badge variant="outline">Mais leve</Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  Download menor (~190 MB) e menor uso de memória, indicado para máquinas mais
                  modestas.
                </span>
              </div>
            </label>
          </RadioGroup>
        </CardContent>
      </Card>
    </div>
  )
}
