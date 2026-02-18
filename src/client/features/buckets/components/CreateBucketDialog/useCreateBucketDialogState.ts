import { useCallback, useRef, useState } from 'react'

export function useCreateBucketDialogState() {
  const [isOpen, setIsOpen] = useState(false)
  const [pendingTokenId, setPendingTokenId] = useState('')
  const [tokenSearch, setTokenSearch] = useState('')
  const [componentsTouched, setComponentsTouched] = useState(false)
  const lastOpenSignalRef = useRef<number | null>(null)

  const resetPickerState = useCallback(() => {
    setPendingTokenId('')
    setTokenSearch('')
    setComponentsTouched(false)
  }, [])

  const consumeOpenSignal = useCallback((openSignal?: number): boolean => {
    if (!openSignal) return false
    if (openSignal === lastOpenSignalRef.current) return false
    lastOpenSignalRef.current = openSignal
    return true
  }, [])

  return {
    componentsTouched,
    consumeOpenSignal,
    isOpen,
    pendingTokenId,
    resetPickerState,
    setComponentsTouched,
    setIsOpen,
    setPendingTokenId,
    setTokenSearch,
    tokenSearch,
  }
}
