import type { ReactNode } from 'react'

import { formatTokenAmountParts } from '@/client/ui/lib/formatTokenAmount'

type TokenAmountProps = {
  value: string | number | null | undefined
  totalLength?: number
  fallback?: ReactNode
  className?: string
}

function fallbackToString(value: ReactNode): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return value.toString()
  return '—'
}

export function TokenAmount({
  value,
  totalLength,
  fallback = '—',
  className,
}: TokenAmountProps) {
  const parts = formatTokenAmountParts(value, {
    totalLength,
    fallback: fallbackToString(fallback),
  })

  if (!parts) {
    return <span className={className}>{fallback}</span>
  }

  if (parts.kind !== 'tiny') {
    return <span className={className}>{parts.text}</span>
  }

  return (
    <span className={className}>
      <span>
        {parts.sign}
        {parts.main}
      </span>
      <sub>{parts.leadingZeroCount}</sub>
      <span>{parts.significantDigits}</span>
    </span>
  )
}
