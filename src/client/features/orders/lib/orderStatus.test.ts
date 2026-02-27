import { describe, expect, it } from 'vitest'

import {
  isFailureOrderStatus,
  isInProgressOrderStatus,
  isTerminalOrderStatus,
} from './orderStatus'

describe('orderStatus helpers', () => {
  it('detects terminal statuses', () => {
    expect(isTerminalOrderStatus('SUCCESS')).toBe(true)
    expect(isTerminalOrderStatus('FAILED')).toBe(true)
    expect(isTerminalOrderStatus('REFUNDED')).toBe(true)
    expect(isTerminalOrderStatus('INCOMPLETE_DEPOSIT')).toBe(true)
    expect(isTerminalOrderStatus('PROCESSING')).toBe(false)
  })

  it('detects failure statuses', () => {
    expect(isFailureOrderStatus('FAILED')).toBe(true)
    expect(isFailureOrderStatus('REFUNDED')).toBe(true)
    expect(isFailureOrderStatus('INCOMPLETE_DEPOSIT')).toBe(true)
    expect(isFailureOrderStatus('SUCCESS')).toBe(false)
  })

  it('detects in-progress statuses', () => {
    expect(isInProgressOrderStatus('PENDING_DEPOSIT')).toBe(true)
    expect(isInProgressOrderStatus('KNOWN_DEPOSIT_TX')).toBe(true)
    expect(isInProgressOrderStatus('PROCESSING')).toBe(true)
    expect(isInProgressOrderStatus('SUCCESS')).toBe(false)
    expect(isInProgressOrderStatus('FAILED')).toBe(false)
  })
})
