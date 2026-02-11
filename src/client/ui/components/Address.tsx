import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { copyToClipboard } from '@/client/ui/lib/clipboard'
import { formatShortAddress } from '@/shared/format'

export function Address({
  address,
  placeholder = '—',
  startChars = 4,
  endChars = 4,
  className,
  title,
  testId,
  copyable = false,
  copyValue,
  copyLabel = 'COPY',
  copiedLabel = 'COPIED',
  copyTitle = 'Copy address',
  copiedTitle = 'Copied',
  copyResetMs = 1200,
  copyTestId,
}: {
  address: string | null | undefined
  placeholder?: ReactNode
  startChars?: number
  endChars?: number
  className?: string
  title?: string
  testId?: string
  copyable?: boolean
  copyValue?: string
  copyLabel?: string
  copiedLabel?: string
  copyTitle?: string
  copiedTitle?: string
  copyResetMs?: number
  copyTestId?: string
}) {
  const raw = address?.trim() ?? ''
  const copyRaw = copyValue?.trim() ?? raw
  const display = raw
    ? formatShortAddress(raw, startChars, endChars)
    : placeholder
  const resolvedTitle = title ?? (raw ? raw : undefined)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  )
  const copyTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    if (!copyRaw) return
    try {
      const ok = await copyToClipboard(copyRaw)
      setCopyState(ok ? 'copied' : 'failed')
    } catch {
      setCopyState('failed')
    }

    if (copyTimeoutRef.current) {
      window.clearTimeout(copyTimeoutRef.current)
    }
    copyTimeoutRef.current = window.setTimeout(() => {
      setCopyState('idle')
    }, copyResetMs)
  }

  const isCopied = copyState === 'copied'
  const isFailed = copyState === 'failed'

  if (!copyable) {
    return (
      <span
        className={['font-mono', className].filter(Boolean).join(' ')}
        title={resolvedTitle}
        data-testid={testId}
      >
        {display}
      </span>
    )
  }

  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span
        className={['font-mono', className].filter(Boolean).join(' ')}
        title={resolvedTitle}
        data-testid={testId}
      >
        {display}
      </span>
      <button
        type="button"
        className={[
          't-btn shrink-0 cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          isCopied ? 'bg-ink text-paper animate-pulse' : '',
          isFailed ? 'border-red-700 text-red-700 animate-pulse' : '',
        ].join(' ')}
        disabled={!copyRaw}
        onClick={() => void handleCopy()}
        title={isCopied ? copiedTitle : isFailed ? 'Copy failed' : copyTitle}
        data-testid={copyTestId}
      >
        {isCopied ? copiedLabel : isFailed ? 'FAILED' : copyLabel}
      </button>
    </span>
  )
}
