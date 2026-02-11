import { useEffect, useRef, useState } from 'react'
import { copyToClipboard } from './clipboard'

type CopyState = 'idle' | 'copied' | 'failed'

export function useClipboardCopyState(copyResetMs = 1200) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function clearCopyTimeout() {
    if (!copyTimeoutRef.current) return
    clearTimeout(copyTimeoutRef.current)
    copyTimeoutRef.current = null
  }

  useEffect(() => {
    return () => {
      clearCopyTimeout()
    }
  }, [])

  async function copy(value: string | null | undefined) {
    if (!value) return false

    let ok = false
    try {
      ok = await copyToClipboard(value)
    } catch {
      ok = false
    }

    setCopyState(ok ? 'copied' : 'failed')
    clearCopyTimeout()
    copyTimeoutRef.current = setTimeout(() => {
      setCopyState('idle')
    }, copyResetMs)

    return ok
  }

  return {
    copy,
    copyState,
    isCopied: copyState === 'copied',
    isFailed: copyState === 'failed',
  }
}
