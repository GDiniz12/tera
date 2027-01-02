import type { Bot } from './types'

export const BOT_MEMORY_TAG_START = '<tera-bot-memory>'
export const BOT_MEMORY_TAG_END = '</tera-bot-memory>'
const MAX_BOT_MEMORY_CHARS = 20_000

const MEMORY_BLOCK_RE = /<tera-bot-memory(?:\s+mode="(replace|append)")?\s*>([\s\S]*?)<\/tera-bot-memory>/gi

export interface MemoryUpdate {
  mode: 'replace' | 'append'
  content: string
}

export function extractBotMemoryUpdate(text: string): MemoryUpdate | null {
  let match: RegExpExecArray | null
  let last: MemoryUpdate | null = null
  MEMORY_BLOCK_RE.lastIndex = 0
  while ((match = MEMORY_BLOCK_RE.exec(text)) !== null) {
    const mode = match[1] === 'append' ? 'append' : 'replace'
    const content = (match[2] ?? '').trim()
    last = { mode, content }
  }
  return last
}

export function applyBotMemoryUpdate(currentMemory: string, update: MemoryUpdate): string {
  const next =
    update.mode === 'append'
      ? [currentMemory.trim(), update.content].filter(Boolean).join('\n\n')
      : update.content
  return next.slice(0, MAX_BOT_MEMORY_CHARS)
}

export function buildBotInstructions(bot: Bot, globalInstructions: string): string {
  const sections: string[] = []
  const trimmedGlobal = globalInstructions.trim()
  if (trimmedGlobal) sections.push(trimmedGlobal)

  const headerLines = [`Você está atuando como o bot "${bot.name}".`]
  if (bot.role.trim()) headerLines.push(`Papel: ${bot.role.trim()}`)
  if (bot.description.trim()) headerLines.push(`Objetivo: ${bot.description.trim()}`)
  sections.push(headerLines.join('\n'))

  if (bot.instructions.trim()) {
    sections.push(`Instruções do bot:\n${bot.instructions.trim()}`)
  }

  if (bot.memory.trim()) {
    sections.push(`Memória persistente atual do bot:\n${bot.memory.trim()}`)
  }

  sections.push(
    [
      'Memória persistente:',
      `Se você descobrir fatos, decisões ou pendências importantes que deve lembrar nas próximas execuções, inclua ao final da sua resposta um bloco ${BOT_MEMORY_TAG_START}...${BOT_MEMORY_TAG_END} (ou <tera-bot-memory mode="append">...</tera-bot-memory> para apenas acrescentar).`,
      'Só inclua esse bloco quando realmente houver algo relevante para atualizar na memória.',
    ].join('\n'),
  )

  return sections.join('\n\n')
}
