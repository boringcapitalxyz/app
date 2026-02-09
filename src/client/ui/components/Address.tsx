import type { ReactNode } from 'react'

import { formatShortAddress } from '@/shared/format'

export function Address({
  address,
  placeholder = '—',
  startChars = 4,
  endChars = 4,
  className,
  title,
  testId,
}: {
  address: string | null | undefined
  placeholder?: ReactNode
  startChars?: number
  endChars?: number
  className?: string
  title?: string
  testId?: string
}) {
  const raw = address?.trim() ?? ''
  const display = raw
    ? formatShortAddress(raw, startChars, endChars)
    : placeholder
  const resolvedTitle = title ?? (raw ? raw : undefined)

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
