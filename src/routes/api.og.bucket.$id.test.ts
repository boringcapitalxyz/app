import { describe, expect, it, vi } from 'vitest'

import { renderBucketOgResponse } from './api.og.bucket.$id'
import { renderBucketOgFallbackPng } from '@/server/utils/og/bucketOgImage'

function makeDeps(
  overrides: Partial<NonNullable<Parameters<typeof renderBucketOgResponse>[1]>>,
): NonNullable<Parameters<typeof renderBucketOgResponse>[1]> {
  return {
    getBasketById: vi.fn(() =>
      Promise.resolve({
        basket: {
          id: 'left-curve',
          name: 'Left-curve',
          description: 'Blue-chip majors for the simple investor.',
          riskTag: 'medium',
          benchmarkIds: [],
          components: [{ assetId: 'nep141:btc.omft.near', weightBps: 10_000 }],
        },
        pageConfig: {
          compareDays: 365,
          defaultSpendAmount: '0',
          defaultSlippageBps: 50,
          defaultFundingTokenId: undefined,
        },
      }),
    ),
    getIntentTokenMetadata: vi.fn(() =>
      Promise.resolve(new Map([['nep141:btc.omft.near', { symbol: 'BTC' }]])),
    ),
    getOrSetCache: vi.fn(({ factory }) => factory()),
    renderBucketOgPng: vi.fn(
      () =>
        new Uint8Array([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03,
        ]),
    ),
    renderBucketOgFallbackPng: vi.fn(() => renderBucketOgFallbackPng()),
    logError: vi.fn(),
    ...overrides,
  }
}

describe('api.og.bucket.$id', () => {
  it('returns 404 when bucket is missing', async () => {
    const deps = makeDeps({
      getBasketById: vi.fn(() => Promise.resolve(null)),
    })

    const res = await renderBucketOgResponse('missing', deps)
    expect(res.status).toBe(404)
    expect(deps.renderBucketOgFallbackPng).not.toHaveBeenCalled()
  })

  it('returns image/png even when basket lookup throws', async () => {
    const deps = makeDeps({
      getBasketById: vi.fn(() => Promise.reject(new Error('db down'))),
    })

    const res = await renderBucketOgResponse('left-curve', deps)
    const body = new Uint8Array(await res.arrayBuffer())

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(body.length).toBeGreaterThan(0)
    expect(deps.renderBucketOgFallbackPng).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'bucket_og_fallback',
        stage: 'basket_lookup',
        bucketId: 'left-curve',
      }),
    )
  })

  it('continues rendering when metadata lookup fails', async () => {
    const deps = makeDeps({
      getIntentTokenMetadata: vi.fn(() =>
        Promise.reject(new Error('metadata failure')),
      ),
    })

    const res = await renderBucketOgResponse('left-curve', deps)

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(deps.renderBucketOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({ symbol: 'BTC' }),
        ]),
      }),
    )
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'bucket_og_metadata_failed',
        stage: 'metadata_fetch',
        bucketId: 'left-curve',
      }),
    )
  })

  it('returns fallback image when PNG render throws', async () => {
    const deps = makeDeps({
      renderBucketOgPng: vi.fn(() => {
        throw new Error('render failed')
      }),
    })

    const res = await renderBucketOgResponse('left-curve', deps)
    const body = new Uint8Array(await res.arrayBuffer())

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(body.length).toBeGreaterThan(0)
    expect(deps.renderBucketOgFallbackPng).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'bucket_og_fallback',
        stage: 'render',
        bucketId: 'left-curve',
      }),
    )
  })
})
