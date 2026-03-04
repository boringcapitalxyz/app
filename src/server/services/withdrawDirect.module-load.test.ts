// @vitest-environment node

import { describe, expect, it } from 'vitest'

describe('withdrawDirect module load', () => {
  it('loads in Node runtime without ESM subpath import failures', async () => {
    const module = await import('./withdrawDirect')

    expect(typeof module.estimateNearDirectWithdrawal).toBe('function')
    expect(typeof module.buildNearDirectWithdrawalIntents).toBe('function')
  })
})
