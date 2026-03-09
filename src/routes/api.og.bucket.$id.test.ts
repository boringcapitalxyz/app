import { describe, expect, it, vi } from 'vitest'

import { renderBucketOgResponse } from './api.og.bucket.$id'
import { renderBucketOgFallbackPng } from '@/server/utils/og/bucketOgImage'

const { tokenIconSrcMock } = vi.hoisted(() => ({
  tokenIconSrcMock: vi.fn(),
}))

vi.mock('@/shared/domain/tokenIcons', () => ({
  getTokenIconSrc: tokenIconSrcMock,
}))

function makeDeps(
  overrides: Partial<NonNullable<Parameters<typeof renderBucketOgResponse>[1]>>,
): NonNullable<Parameters<typeof renderBucketOgResponse>[1]> {
  return {
    getBucketById: vi.fn(() =>
      Promise.resolve({
        bucket: {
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
  it('passes static token icon to OG renderer when available', async () => {
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === 'nep141:btc.omft.near') {
        return '/static/icons/tokens/nep141%3Abtc.omft.near.svg'
      }
      return undefined
    })
    const deps = makeDeps({})

    const res = await renderBucketOgResponse('left-curve', deps)

    expect(res.status).toBe(200)
    expect(deps.renderBucketOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({
            assetId: 'nep141:btc.omft.near',
            symbol: 'BTC',
            icon: '/static/icons/tokens/nep141%3Abtc.omft.near.svg',
          }),
        ]),
      }),
    )
  })

  it('normalizes wrapped NEAR symbol before passing components to the OG renderer', async () => {
    tokenIconSrcMock.mockReset()
    const deps = makeDeps({
      getBucketById: vi.fn(() =>
        Promise.resolve({
          bucket: {
            id: 'near-bucket',
            name: 'NEAR bucket',
            description: 'Wrapped NEAR exposure.',
            riskTag: 'medium',
            benchmarkIds: [],
            components: [{ assetId: 'nep141:wrap.near', weightBps: 10_000 }],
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
        Promise.resolve(new Map([['nep141:wrap.near', { symbol: 'wNEAR' }]])),
      ),
    })

    const res = await renderBucketOgResponse('near-bucket', deps)

    expect(res.status).toBe(200)
    expect(deps.renderBucketOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({
            assetId: 'nep141:wrap.near',
            symbol: 'NEAR',
          }),
        ]),
      }),
    )
  })

  it('returns 404 when bucket is missing', async () => {
    tokenIconSrcMock.mockReset()
    const deps = makeDeps({
      getBucketById: vi.fn(() => Promise.resolve(null)),
    })

    const res = await renderBucketOgResponse('missing', deps)
    expect(res.status).toBe(404)
    expect(deps.renderBucketOgFallbackPng).not.toHaveBeenCalled()
  })

  it('returns image/png even when bucket lookup throws', async () => {
    tokenIconSrcMock.mockReset()
    const deps = makeDeps({
      getBucketById: vi.fn(() => Promise.reject(new Error('db down'))),
    })

    const res = await renderBucketOgResponse('left-curve', deps)
    const body = new Uint8Array(await res.arrayBuffer())

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-request-id')).toEqual(expect.any(String))
    expect(body.length).toBeGreaterThan(0)
    expect(deps.renderBucketOgFallbackPng).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'bucket_og_fallback',
        stage: 'bucket_lookup',
        bucketId: 'left-curve',
        requestId: expect.any(String),
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
      }),
    )
  })

  it('continues rendering when metadata lookup fails', async () => {
    tokenIconSrcMock.mockImplementation((assetId: string) => {
      if (assetId === 'nep141:btc.omft.near') {
        return '/static/icons/tokens/nep141%3Abtc.omft.near.svg'
      }
      return undefined
    })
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
          expect.objectContaining({
            symbol: 'BTC',
            icon: '/static/icons/tokens/nep141%3Abtc.omft.near.svg',
          }),
        ]),
      }),
    )
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'bucket_og_metadata_failed',
        stage: 'metadata_fetch',
        bucketId: 'left-curve',
        requestId: expect.any(String),
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
      }),
    )
  })

  it('returns fallback image when PNG render throws', async () => {
    tokenIconSrcMock.mockReset()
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

  it('continues rendering when token icon is unavailable', async () => {
    tokenIconSrcMock.mockReset()
    const deps = makeDeps({
      getBucketById: vi.fn(() =>
        Promise.resolve({
          bucket: {
            id: 'unknown-token',
            name: 'Unknown token bucket',
            description: 'No icon available.',
            riskTag: 'medium',
            benchmarkIds: [],
            components: [{ assetId: 'unknown:token', weightBps: 10_000 }],
          },
          pageConfig: {
            compareDays: 365,
            defaultSpendAmount: '0',
            defaultSlippageBps: 50,
            defaultFundingTokenId: undefined,
          },
        }),
      ),
      getIntentTokenMetadata: vi.fn(() => Promise.resolve(new Map())),
    })

    const res = await renderBucketOgResponse('unknown-token', deps)

    expect(res.status).toBe(200)
    expect(deps.renderBucketOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({
            assetId: 'unknown:token',
            symbol: 'TOKEN',
            icon: undefined,
          }),
        ]),
      }),
    )
  })
})
