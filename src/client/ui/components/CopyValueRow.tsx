import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

function copyWithExecCommand(text: string): boolean {
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', 'true')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '0'
    textarea.style.opacity = '0'
    textarea.style.pointerEvents = 'none'

    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall back to execCommand
  }

  return copyWithExecCommand(text)
}

export function CopyValueRow({
  value,
  placeholder = '—',
  renderValue,
  valueTestId,
  valueClassName = 'min-w-0 flex-1 break-all font-mono text-t9',
  isMutedWhenEmpty = true,
  buttonLabel = 'COPY',
  buttonCopiedLabel = 'COPIED',
  buttonTitle = 'Copy',
  buttonCopiedTitle = 'Copied',
  copyResetMs = 1200,
}: {
  value: string | null | undefined
  placeholder?: ReactNode
  renderValue?: (value: string) => ReactNode
  valueTestId?: string
  valueClassName?: string
  isMutedWhenEmpty?: boolean
  buttonLabel?: string
  buttonCopiedLabel?: string
  buttonTitle?: string
  buttonCopiedTitle?: string
  copyResetMs?: number
}) {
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
    if (!value) return
    try {
      const ok = await copyToClipboard(value)
      setCopyState(ok ? 'copied' : 'failed')
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current)
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopyState('idle')
      }, copyResetMs)
    } catch {
      setCopyState('failed')
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current)
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopyState('idle')
      }, copyResetMs)
    }
  }

  const isCopied = copyState === 'copied'
  const isFailed = copyState === 'failed'

  return (
    <div className="flex items-start gap-2">
      <div
        className={[
          valueClassName,
          !value && isMutedWhenEmpty ? 'text-muted' : '',
        ].join(' ')}
        data-testid={valueTestId}
      >
        {value ? (renderValue ? renderValue(value) : value) : placeholder}
      </div>
      <button
        type="button"
        className={[
          't-btn shrink-0 cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          isCopied ? 'bg-ink text-paper animate-pulse' : '',
          isFailed ? 'border-red-700 text-red-700 animate-pulse' : '',
        ].join(' ')}
        disabled={!value}
        onClick={() => void handleCopy()}
        title={
          isCopied ? buttonCopiedTitle : isFailed ? 'Copy failed' : buttonTitle
        }
      >
        {isCopied ? buttonCopiedLabel : isFailed ? 'FAILED' : buttonLabel}
      </button>
    </div>
  )
}
