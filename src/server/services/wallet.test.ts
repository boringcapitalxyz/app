import { beforeEach, describe, expect, it } from 'vitest'

import { clearCacheForTests } from '../lib/cache'
import { isAppError } from '../lib/errors/appError'
import { getIntentsBalances, getIntentsOwnedTokenIds } from './wallet'

describe('getIntentsBalances', () => {
  beforeEach(() => {
    clearCacheForTests()
  })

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
    expect(res.errors).toHaveLength(1)
    expect(res.errors[0]?.tokenId).toBe('bad')
    expect(isAppError(res.errors[0]?.error)).toBe(true)
    expect(res.errors[0]?.error.appError.machine).toMatchObject({
      domain: 'WALLET',
      reason: 'BALANCE_QUERY_FAILED',
    })
    expect(res.errors[0]?.error.appError.debug.entityId).toBe('bad')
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

  it('resolves legacy token aliases to canonical balances', async () => {
    const legacyId =
      '1cs_v1:sol:spl:A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS'
    const canonicalId = 'nep141:zec.omft.near'

    const res = await getIntentsBalances({
      intentsAccountId: 'user.near',
      tokenIds: [legacyId],
      resolveAliases: () => Promise.resolve(new Map([[legacyId, canonicalId]])),
      fetcher: (_accountId, tokenId) => {
        if (tokenId === canonicalId) return Promise.resolve('3256967')
        return Promise.resolve('0')
      },
    })

    expect(res.balances[legacyId]).toBe('3256967')
    expect(res.errors).toEqual([])
  })
})

describe('getIntentsOwnedTokenIds', () => {
  beforeEach(() => {
    clearCacheForTests()
  })

  it('paginates mt_tokens_for_owner and extracts token_ids', async () => {
    const rpcCalls: Array<{ fromIndex: number; limit: number }> = []

    const rpc = (_method: string, params?: unknown) => {
      const p = params as { args_base64?: string }
      const decoded = JSON.parse(
        Buffer.from(p.args_base64 ?? '', 'base64').toString('utf-8'),
      ) as { from_index?: string; limit?: number }

      const fromIndex = Number(decoded.from_index ?? 0)
      const limit = Number(decoded.limit ?? 0)
      rpcCalls.push({ fromIndex, limit })

      const page =
        fromIndex === 0
          ? [{ token_id: 't1' }, { token_id: 't2' }]
          : fromIndex === 2
            ? [{ token_id: 't3' }]
            : []

      return Promise.resolve({
        result: Array.from(Buffer.from(JSON.stringify(page), 'utf-8')),
      })
    }

    const res = await getIntentsOwnedTokenIds({
      intentsAccountId: 'user',
      limit: 10,
      rpc,
    })

    expect(res).toEqual(['t1', 't2', 't3'])
    expect(rpcCalls).toEqual([
      { fromIndex: 0, limit: 10 },
      { fromIndex: 2, limit: 8 },
      { fromIndex: 3, limit: 7 },
    ])
  })

  it('accepts string token ids in response', async () => {
    const rpc = () => {
      return Promise.resolve({
        result: Array.from(
          Buffer.from(JSON.stringify(['a', 'b', 'c']), 'utf-8'),
        ),
      })
    }

    const res = await getIntentsOwnedTokenIds({
      intentsAccountId: 'user',
      limit: 3,
      rpc,
    })
    expect(res).toEqual(['a', 'b', 'c'])
  })
})
