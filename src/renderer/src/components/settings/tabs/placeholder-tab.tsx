import type { ComponentType } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'

export function PlaceholderTab({
  title,
  description,
  phaseLabel,
  items,
  icon: Icon,
}: {
  title: string
  description: string
  phaseLabel: string
  items: readonly string[]
  icon: ComponentType<{ className?: string }>
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge variant="outline">{phaseLabel}</Badge>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Controles planejados</CardTitle>
          <CardDescription>
            A estrutura de persistência e validação já está pronta; os controles interativos desta
            aba serão conectados na {phaseLabel.toLowerCase()}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Empty className="border bg-muted/20 py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon />
              </EmptyMedia>
              <EmptyTitle>{title}</EmptyTitle>
              <EmptyDescription>
                Os ajustes abaixo serão disponibilizados nesta seção.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
          <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
