import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useCreateBasketDialogState } from './useCreateBasketDialogState'

describe('useCreateBasketDialogState', () => {
  it('consumes each open signal value only once', () => {
    const { result } = renderHook(() => useCreateBasketDialogState())

    expect(result.current.consumeOpenSignal(undefined)).toBe(false)
    expect(result.current.consumeOpenSignal(0)).toBe(false)
    expect(result.current.consumeOpenSignal(1)).toBe(true)
    expect(result.current.consumeOpenSignal(1)).toBe(false)
    expect(result.current.consumeOpenSignal(2)).toBe(true)
  })

  it('resets picker state fields together', () => {
    const { result } = renderHook(() => useCreateBasketDialogState())

    act(() => {
      result.current.setPendingTokenId('near:usdc')
      result.current.setTokenSearch('usd')
      result.current.setComponentsTouched(true)
    })

    act(() => {
      result.current.resetPickerState()
    })

    expect(result.current.pendingTokenId).toBe('')
    expect(result.current.tokenSearch).toBe('')
    expect(result.current.componentsTouched).toBe(false)
  })
})
