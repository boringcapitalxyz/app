import type { ReactNode } from 'react'

import { useClipboardCopyState } from '@/client/ui/lib/useClipboardCopyState'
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
  const { copy, isCopied, isFailed } = useClipboardCopyState(copyResetMs)

  const handleCopy = async () => {
    if (!copyRaw) return
    await copy(copyRaw)
  }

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
          'inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center px-0 transition-colors disabled:cursor-not-allowed disabled:opacity-50 text-sm',
          isCopied ? 'bg-ink text-paper animate-pulse' : '',
          isFailed ? 'border-red-700 text-red-700 animate-pulse' : '',
        ].join(' ')}
        disabled={!copyRaw}
        onClick={() => void handleCopy()}
        aria-label={isCopied ? copiedLabel : isFailed ? 'FAILED' : copyLabel}
        title={isCopied ? copiedTitle : isFailed ? 'Copy failed' : copyTitle}
        data-testid={copyTestId}
      >
        <span aria-hidden>{isCopied ? '✓' : isFailed ? '!' : '⧉'}</span>
      </button>
    </span>
  )
}
