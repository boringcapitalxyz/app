import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchJsonMock } = vi.hoisted(() => ({
  fetchJsonMock: vi.fn(),
}))

vi.mock('@/server/lib/http', () => ({
  fetchJson: fetchJsonMock,
}))

describe('oneClickStatus', () => {
  beforeEach(async () => {
    process.env.ONECLICK_BASE_URL = 'https://example.com'
    process.env.ONECLICK_API_KEY = 'test_key'

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    delete process.env.ONECLICK_BASE_URL
    delete process.env.ONECLICK_API_KEY

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()
  })

  it('tolerates empty explorerUrl and null refundReason from the 1Click API', async () => {
    fetchJsonMock.mockResolvedValue({
      status: 'SUCCESS',
      updatedAt: '2026-02-10T08:05:34.000Z',
      swapDetails: {
        destinationChainTxHashes: [{ hash: 'tx1', explorerUrl: '' }],
        refundReason: null,
      },
    })

    const { oneClickStatus } = await import('@/server/integrations/oneclick')

    const res = await oneClickStatus({ depositAddress: 'deposit.near' })

    expect(res.status).toBe('SUCCESS')
    expect(res.swapDetails?.destinationChainTxHashes?.[0]?.hash).toBe('tx1')
    expect(res.swapDetails?.destinationChainTxHashes?.[0]?.explorerUrl).toBe(
      undefined,
    )
    expect(res.swapDetails?.refundReason).toBe(undefined)
  })
})
