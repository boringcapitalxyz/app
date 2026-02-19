import { Identifier } from './Identifier'
import type { ReactNode } from 'react'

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
  return (
    <Identifier
      value={address}
      placeholder={placeholder}
      startChars={startChars}
      endChars={endChars}
      className={className}
      title={title}
      testId={testId}
      copyable={copyable}
      copyValue={copyValue}
      copyLabel={copyLabel}
      copiedLabel={copiedLabel}
      copyTitle={copyTitle}
      copiedTitle={copiedTitle}
      copyResetMs={copyResetMs}
      copyTestId={copyTestId}
    />
  )
}
