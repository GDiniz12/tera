/**
 * Converte texto em Markdown para texto puro legível, removendo marcações
 * sintáticas (cabeçalhos, ênfases, links, cercas de código, tabelas etc.)
 * e preservando o conteúdo textual e o código interno.
 */
export function markdownToPlainText(markdown: string): string {
  if (!markdown) return ''

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const output: string[] = []
  let inFence = false
  let fenceChar = ''
  let fenceLength = 0

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    // Blocos de código cercados (``` ou ~~~)
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]
        fenceLength = marker.length
        continue
      }
      if (marker[0] === fenceChar && marker.length >= fenceLength && trimmed === marker) {
        inFence = false
        fenceChar = ''
        fenceLength = 0
        continue
      }
    }

    if (inFence) {
      output.push(rawLine)
      continue
    }

    // Regras horizontais (---, ***, ___)
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      output.push('')
      continue
    }

    // Linhas separadoras de tabela GFM (| --- | :---: |)
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(trimmed) && trimmed.includes('-')) {
      continue
    }

    // Linhas de tabela GFM
    if (/^\|.*\|$/.test(trimmed)) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((cell) => stripInlineMarkdown(cell.trim()))
      output.push(cells.join('\t'))
      continue
    }

    let line = rawLine

    // Blockquotes (> )
    line = line.replace(/^\s*(?:>\s?)+/, '')

    // Cabeçalhos (# a ######)
    line = line.replace(/^\s*#{1,6}\s+/, '')
    line = line.replace(/\s+#+\s*$/, '')

    // Checkboxes de lista de tarefas (- [x] / - [ ])
    line = line.replace(/^(\s*)[-*+]\s+\[[ xX]\]\s+/, '$1')

    // Marcadores de lista não ordenada e ordenada
    line = line.replace(/^(\s*)[-*+]\s+/, '$1')
    line = line.replace(/^(\s*)\d+[.)]\s+/, '$1')

    output.push(stripInlineMarkdown(line))
  }

  return output
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function stripInlineMarkdown(text: string): string {
  let result = text

  // Quebras de linha HTML
  result = result.replace(/<br\s*\/?>/gi, '\n')

  // Imagens ![alt](url) -> alt
  result = result.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')

  // Links [texto](url) -> texto
  result = result.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

  // Links de referência [texto][ref] -> texto
  result = result.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')

  // Autolinks <https://...> -> https://...
  result = result.replace(/<(https?:\/\/[^>]+)>/g, '$1')

  // Código inline (`codigo` ou ``codigo``)
  result = result.replace(/`+([^`]+?)`+/g, '$1')

  // Tachado ~~texto~~
  result = result.replace(/~~([^~]+)~~/g, '$1')

  // Negrito + itálico ***texto*** ou ___texto___
  result = result.replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
  result = result.replace(/(^|[^\w])___([^_]+)___([^\w]|$)/g, '$1$2$3')

  // Negrito **texto** ou __texto__
  result = result.replace(/\*\*([^*]+)\*\*/g, '$1')
  result = result.replace(/(^|[^\w])__([^_]+)__([^\w]|$)/g, '$1$2$3')

  // Itálico *texto* ou _texto_ (preservando snake_case)
  result = result.replace(/\*([^*\n]+)\*/g, '$1')
  result = result.replace(/(^|[^\w])_([^_\n]+)_([^\w]|$)/g, '$1$2$3')

  // Escapes comuns de Markdown (\*, \_, \#, \`, etc.)
  result = result.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')

  return result
}
