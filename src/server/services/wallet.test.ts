import { describe, expect, it } from 'vitest'

import { getIntentsBalances } from './wallet'

describe('getIntentsBalances', () => {
  it('dedupes tokenIds and returns balances', async () => {
    const calls: Array<{ intentsAccountId: string; tokenId: string }> = []
    const res = await getIntentsBalances({
      intentsAccountId: 'user.near',
      tokenIds: ['token-a', 'token-a', 'token-b'],
      concurrency: 2,
      fetcher: (intentsAccountId, tokenId) => {
        calls.push({ intentsAccountId, tokenId })
        return Promise.resolve(`${tokenId}-balance`)
      },
    })

    expect(res.balances).toEqual({
      'token-a': 'token-a-balance',
      'token-b': 'token-b-balance',
    })
    expect(calls).toHaveLength(2)
  })

  it("captures per-token failures and sets failed balance to '0'", async () => {
    const res = await getIntentsBalances({
      intentsAccountId: 'user.near',
      tokenIds: ['good', 'bad'],
      fetcher: (_accountId, tokenId) => {
        if (tokenId === 'bad') return Promise.reject(new Error('boom'))
        return Promise.resolve('123')
      },
    })

    expect(res.balances.good).toBe('123')
    expect(res.balances.bad).toBe('0')
    expect(res.errors).toEqual([{ tokenId: 'bad', message: 'boom' }])
  })

  it('caps tokenIds to 50', async () => {
    const calls: Array<string> = []
    const tokenIds = Array.from({ length: 60 }, (_, i) => `t${i}`)

    const res = await getIntentsBalances({
      intentsAccountId: 'user.near',
      tokenIds,
      fetcher: (_accountId, tokenId) => {
        calls.push(tokenId)
        return Promise.resolve('1')
      },
    })

    expect(Object.keys(res.balances)).toHaveLength(50)
    expect(calls).toHaveLength(50)
    expect(res.errors).toEqual([])
  })
})
