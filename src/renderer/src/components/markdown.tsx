import { isValidElement, memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { cn } from 'cn'
import { Separator } from '@/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children)
  return ''
}

function MarkdownCodeBlock({ code, language }: { code: string; language: string }) {
  const normalized = code.replace(/\n$/, '')
  const lines = useHighlightedCode(normalized, language)
  return (
    <CodeBlock className="my-3">
      {language ? (
        <CodeBlockHeader>
          <CodeBlockTitle className="font-mono text-xs text-muted-foreground">
            {language}
          </CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={normalized} aria-label="Copiar código" />
          </CodeBlockActions>
        </CodeBlockHeader>
      ) : (
        <CodeBlockActions>
          <CodeBlockCopyButton value={normalized} aria-label="Copiar código" />
        </CodeBlockActions>
      )}
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mt-5 mb-2.5 border-b border-border pb-1.5 text-xl font-semibold tracking-tight first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-2 border-b border-border pb-1 text-lg font-semibold tracking-tight first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-1.5 text-base font-semibold tracking-tight first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-3.5 mb-1 text-sm font-semibold tracking-tight first:mt-0">{children}</h4>
  ),
  h5: ({ children }) => (
    <h5 className="mt-3 mb-1 text-sm font-medium text-foreground first:mt-0">{children}</h5>
  ),
  h6: ({ children }) => (
    <h6 className="mt-3 mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground first:mt-0">
      {children}
    </h6>
  ),
  p: ({ children }) => <p className="leading-relaxed [&:not(:first-child)]:mt-2.5">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-muted-foreground line-through">{children}</del>,
  ul: ({ className, children }) => {
    const taskList = className?.includes('contains-task-list')
    return (
      <ul
        className={cn(
          'my-2.5 flex flex-col gap-1 [ul_&]:my-1 [ol_&]:my-1',
          taskList ? 'list-none pl-0' : 'list-disc pl-6',
          className,
        )}
      >
        {children}
      </ul>
    )
  },
  ol: ({ className, children }) => (
    <ol
      className={cn(
        'my-2.5 flex list-decimal flex-col gap-1 pl-6 [ul_&]:my-1 [ol_&]:my-1',
        className,
      )}
    >
      {children}
    </ol>
  ),
  li: ({ className, children }) => (
    <li className={cn('leading-relaxed [&>p]:mt-0 [&>p]:inline', className)}>{children}</li>
  ),
  input: ({ type, checked, ...props }) =>
    type === 'checkbox' ? (
      <input
        type="checkbox"
        checked={Boolean(checked)}
        readOnly
        aria-label="Item da lista de tarefas"
        className="mr-2 size-3.5 translate-y-0.5 accent-primary"
      />
    ) : (
      <input type={type} checked={checked} {...props} />
    ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-border pl-3.5 italic text-muted-foreground [&>p]:mt-0">
      {children}
    </blockquote>
  ),
  hr: () => <Separator className="my-4" />,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-primary underline underline-offset-4 hover:text-primary/80"
    >
      {children}
    </a>
  ),
  img: ({ src, alt }) => (
    <img src={src} alt={alt ?? ''} className="my-3 max-w-full rounded-lg border border-border" />
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-border">
      <Table>{children}</Table>
    </div>
  ),
  thead: ({ children }) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children, style }) => (
    <TableHead style={style} className="whitespace-normal">
      {children}
    </TableHead>
  ),
  td: ({ children, style }) => (
    <TableCell style={style} className="whitespace-normal">
      {children}
    </TableCell>
  ),
  pre: ({ children }) => {
    const child = Array.isArray(children) ? children[0] : children
    if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      const match = /language-([^\s]+)/.exec(child.props.className ?? '')
      const language = match?.[1] ?? ''
      const code = extractText(child.props.children)
      return <MarkdownCodeBlock code={code} language={language} />
    }
    return <MarkdownCodeBlock code={extractText(children)} language="" />
  },
  code: ({ className, children }) => (
    <code
      className={cn(
        'rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground',
        className,
      )}
    >
      {children}
    </code>
  ),
  kbd: ({ children }) => (
    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
      {children}
    </kbd>
  ),
  sub: ({ children }) => <sub className="text-xs">{children}</sub>,
  sup: ({ children }) => <sup className="text-xs">{children}</sup>,
}

export const Markdown = memo(function Markdown({
  content,
  className,
}: {
  content: string
  className?: string
}) {
  return (
    <div className={cn('min-w-0 text-sm leading-relaxed break-words', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
