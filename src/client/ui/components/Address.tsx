import type { ReactNode } from 'react'

function formatShortAddress(
  value: string,
  startChars: number,
  endChars: number,
) {
  const raw = value.trim()
  const start = Math.max(0, startChars)
  const end = Math.max(0, endChars)

  if (!raw) return raw

  const minLength = start + end + 3
  if (raw.length <= minLength) return raw

  return `${raw.slice(0, start)}...${raw.slice(-end)}`
}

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
