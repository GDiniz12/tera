import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function CopyButton({
  value,
  getValue,
  label = 'Copiar',
  copiedLabel = 'Copiado',
  className,
}: {
  value?: string
  getValue?: () => string
  label?: string
  copiedLabel?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timeout)
  }, [copied])

  function handleCopy() {
    const text = getValue ? getValue() : (value ?? '')
    if (!text) return
    void navigator.clipboard
      .writeText(text)
      .then(() => setCopied(true))
      .catch(() => {})
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-copied={copied || undefined}
            aria-label={copied ? copiedLabel : label}
            className={cn(className)}
            onClick={handleCopy}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? copiedLabel : label}</TooltipContent>
      </Tooltip>
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </>
  )
}
