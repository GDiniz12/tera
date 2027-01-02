import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import { NOTIF_BLUE } from '@/lib/bloub/decor'
import { BotEngine, type BotFrame } from '@/lib/bloub/engine'
import {
  DEFAULT_EXPRESSION,
  EXPRESSION_BY_ID,
  EXPRESSIONS,
  type ExpressionId,
} from '@/lib/bloub/expressions'
import { DEMI_VIEWBOX, RAYON } from '@/lib/bloub/repere'
import {
  COLOR_BY_ID,
  COLORS,
  DEFAULT_COLOR,
  DEFAULT_SHAPE,
  SHAPE_BY_ID,
  SHAPES,
  mixHex,
  type ColorId,
  type ShapeId,
} from '@/lib/bloub/skins'
import { POSES, type StateId } from '@/lib/bloub/states'

export type { ColorId, ExpressionId, ShapeId, StateId }
export { COLORS, DEFAULT_COLOR, DEFAULT_EXPRESSION, DEFAULT_SHAPE, EXPRESSIONS, POSES, SHAPES }

export const SHAPE_LABELS: Record<ShapeId, string> = {
  cercle: 'Círculo',
  galet: 'Seixo',
  squircle: 'Squircle',
  capsule: 'Cápsula',
  triangle: 'Triângulo',
  hexagone: 'Hexágono',
  nuage: 'Nuvem',
  goutte: 'Gota',
}

export const COLOR_LABELS: Record<ColorId, string> = {
  creme: 'Creme',
  bleu: 'Azul',
  violet: 'Violeta',
  vert: 'Verde',
  turquoise: 'Turquesa',
  orange: 'Laranja',
  ambre: 'Âmbar',
  rouge: 'Vermelho',
  rose: 'Rosa',
  gris: 'Cinza',
  brun: 'Marrom',
  encre: 'Tinta',
}

export const EXPRESSION_LABELS: Record<ExpressionId, string> = {
  neutre: 'Neutro',
  attentif: 'Atento',
  curieux: 'Curioso',
  heureux: 'Feliz',
  excite: 'Empolgado',
  fier: 'Orgulhoso',
  hilare: 'Risonho',
  surpris: 'Surpreso',
  mefiant: 'Desconfiado',
  confus: 'Confuso',
  timide: 'Tímido',
  blase: 'Indiferente',
  somnolent: 'Sonolento',
  triste: 'Triste',
  effraye: 'Assustado',
  colere: 'Bravo',
}

export type BotVisualStatus =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'paused'

export function botStatusToBloubState(status: BotVisualStatus): StateId {
  switch (status) {
    case 'running':
      return 'thinking'
    case 'waiting':
      return 'notify'
    case 'completed':
      return 'wink'
    case 'failed':
      return 'exclaim'
    case 'paused':
      return 'sleep'
    case 'idle':
    default:
      return 'idle'
  }
}

export interface BloubAvatarProps {
  size?: number
  shape?: string
  color?: string
  expression?: string
  state?: StateId
  /** Fundo usado para a névoa de profundidade e os olhos vazados. */
  paper?: string
  /** Se definido, renderiza um frame estático nesse instante (em segundos), sem rAF. */
  frozenAt?: number
  className?: string
  ariaLabel?: string
}

const R = RAYON
const VB = DEMI_VIEWBOX
const DARK_PAPER = '#0a0a0a'

function resolveInkColor(colorId: string): string {
  const found = COLOR_BY_ID.get(colorId)?.hex
  if (!found) return '#f1efe9'
  // Em tema escuro, "encre" (#0a0a0c) sumiria no fundo escuro; eleva ligeiramente para manter leitura.
  if (colorId === 'encre') return '#27272a'
  return found
}

export const BloubAvatar = memo(function BloubAvatar({
  size = 40,
  shape = DEFAULT_SHAPE,
  color = 'creme',
  expression = DEFAULT_EXPRESSION,
  state = 'idle',
  paper = DARK_PAPER,
  frozenAt,
  className,
  ariaLabel = 'Avatar do bot',
}: BloubAvatarProps) {
  const rawUid = useId()
  const uid = useMemo(() => rawUid.replace(/[^a-zA-Z0-9_-]/g, ''), [rawUid])
  const maskId = `bloub-mask-${uid}`

  const shapeRadii = useMemo(() => SHAPE_BY_ID.get(shape)?.radii ?? null, [shape])
  const expr = useMemo(() => EXPRESSION_BY_ID.get(expression) ?? null, [expression])
  const ink = useMemo(() => resolveInkColor(color), [color])

  const engineRef = useRef<BotEngine | null>(null)
  const clockRef = useRef(0)

  if (!engineRef.current) {
    engineRef.current = new BotEngine(R, state, shapeRadii, expr)
  }

  const [frame, setFrame] = useState<BotFrame>(() =>
    engineRef.current!.sample(frozenAt ?? 0),
  )

  useEffect(() => {
    const engine = engineRef.current!
    engine.setShape(shapeRadii, clockRef.current)
    if (frozenAt !== undefined) {
      setFrame(engine.sample(frozenAt))
    }
  }, [shapeRadii, frozenAt])

  useEffect(() => {
    const engine = engineRef.current!
    engine.setExpression(expr, clockRef.current)
    if (frozenAt !== undefined) {
      setFrame(engine.sample(frozenAt))
    }
  }, [expr, frozenAt])

  useEffect(() => {
    const engine = engineRef.current!
    if (frozenAt !== undefined) {
      engine.reset(state, 0)
      setFrame(engine.sample(frozenAt))
      return
    }
    engine.setState(state, clockRef.current)
  }, [state, frozenAt])

  useEffect(() => {
    if (frozenAt !== undefined) return
    const engine = engineRef.current!
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      if (last > 0) {
        const dt = Math.min(0.05, (now - last) / 1000)
        clockRef.current += dt
      }
      last = now
      setFrame(engine.sample(clockRef.current))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [frozenAt])

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-VB} ${-VB} ${VB * 2} ${VB * 2}`}
      role="img"
      aria-label={ariaLabel}
      className={className}
    >
      <defs>
        <mask
          id={maskId}
          maskUnits="userSpaceOnUse"
          x={-VB}
          y={-VB}
          width={VB * 2}
          height={VB * 2}
        >
          <path d={frame.bodyPath} fill="#fff" />
          {frame.eyes.map((eye, i) => (
            <path
              key={i}
              d={eye.d}
              transform={eye.matrix}
              opacity={eye.alpha}
              fill="#000"
            />
          ))}
          {frame.notch ? (
            <circle cx={frame.notch.x} cy={frame.notch.y} r={frame.notch.r} fill="#000" />
          ) : null}
        </mask>

        {frame.arcs.map((arc) => (
          <linearGradient
            key={arc.id}
            id={`${uid}-${arc.id}`}
            gradientUnits="userSpaceOnUse"
            x1={arc.grad.x1}
            y1={arc.grad.y1}
            x2={arc.grad.x2}
            y2={arc.grad.y2}
          >
            {arc.grad.stops.map((stopColor, i) => (
              <stop
                key={i}
                offset={i / Math.max(1, arc.grad.stops.length - 1)}
                stopColor={stopColor}
              />
            ))}
          </linearGradient>
        ))}
      </defs>

      {frame.arcs.length > 0 ? (
        <g fill="none" strokeLinecap="round">
          {frame.arcs.map((arc) => (
            <path
              key={`b-${arc.id}`}
              d={arc.back}
              stroke={`url(#${uid}-${arc.id})`}
              strokeWidth={arc.width}
              opacity={arc.opacity}
            />
          ))}
        </g>
      ) : null}

      {frame.dotsBehind && frame.dots.length > 0 ? (
        <g>
          {frame.dots.map((dot, i) => {
            const fill =
              dot.color ??
              (dot.depth === undefined ? ink : mixHex(paper, ink, dot.depth))
            return dot.d ? (
              <path
                key={`pb-${i}`}
                d={dot.d}
                fill={fill}
                opacity={dot.opacity}
                transform={`translate(${dot.x} ${dot.y}) rotate(${dot.rot ?? 0}) scale(${R})`}
              />
            ) : (
              <circle
                key={`pb-${i}`}
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                fill={fill}
                opacity={dot.opacity}
              />
            )
          })}
        </g>
      ) : null}

      <g opacity={frame.bodyAlpha}>
        <path d={frame.bodyPath} fill={paper} />
        <g mask={`url(#${maskId})`}>
          <rect x={-VB} y={-VB} width={VB * 2} height={VB * 2} fill={ink} />
        </g>
      </g>

      {!frame.dotsBehind && frame.dots.length > 0 ? (
        <g>
          {frame.dots.map((dot, i) => {
            const fill =
              dot.color ??
              (dot.depth === undefined ? ink : mixHex(paper, ink, dot.depth))
            return dot.d ? (
              <path
                key={`pf-${i}`}
                d={dot.d}
                fill={fill}
                opacity={dot.opacity}
                transform={`translate(${dot.x} ${dot.y}) rotate(${dot.rot ?? 0}) scale(${R})`}
              />
            ) : (
              <circle
                key={`pf-${i}`}
                cx={dot.x}
                cy={dot.y}
                r={dot.r}
                fill={fill}
                opacity={dot.opacity}
              />
            )
          })}
        </g>
      ) : null}

      {frame.notif ? (
        <circle
          cx={frame.notif.x}
          cy={frame.notif.y}
          r={frame.notif.r}
          fill={NOTIF_BLUE}
        />
      ) : null}

      {frame.arcs.length > 0 ? (
        <g fill="none" strokeLinecap="round">
          {frame.arcs.map((arc) => (
            <path
              key={`f-${arc.id}`}
              d={arc.front}
              stroke={`url(#${uid}-${arc.id})`}
              strokeWidth={arc.width}
              opacity={arc.opacity}
            />
          ))}
        </g>
      ) : null}
    </svg>
  )
})
