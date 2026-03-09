import { describe, expect, it, vi } from 'vitest'

import { renderInvestmentOgResponse } from './api.og.investment.$id'
import { renderInvestmentOgFallbackPng } from '@/server/utils/og/investmentOgImage'

function makeDeps(
  overrides: Partial<
    NonNullable<Parameters<typeof renderInvestmentOgResponse>[1]>
  >,
): NonNullable<Parameters<typeof renderInvestmentOgResponse>[1]> {
  const investmentId = '00000000-0000-0000-0000-000000000101'

  return {
    getInvestmentById: vi.fn(() =>
      Promise.resolve({
        id: investmentId,
        intentsAccountId: 'user.near',
        bucketId: 'left-curve',
        bucketVersion: 1,
        status: 'RUNNING' as const,
        createdAt: new Date('2026-01-15T00:00:00.000Z'),
        updatedAt: new Date('2026-03-02T00:00:00.000Z'),
        openOrderId: '00000000-0000-0000-0000-000000000201',
        openAt: new Date('2026-01-15T00:00:00.000Z'),
      }),
    ),
    getBucketById: vi.fn(() =>
      Promise.resolve({
        bucket: {
          id: 'left-curve',
          name: 'Left-curve',
          description: 'Blue-chip majors.',
          riskTag: 'medium',
          benchmarkIds: [],
          components: [
            { assetId: 'nep141:btc.omft.near', weightBps: 5_000 },
            { assetId: 'nep141:eth.omft.near', weightBps: 3_000 },
            { assetId: 'nep141:sol.omft.near', weightBps: 2_000 },
          ],
        },
        pageConfig: {
          compareDays: 365,
          defaultSpendAmount: '0',
          defaultSlippageBps: 50,
          defaultFundingTokenId: undefined,
        },
      }),
    ),
    getTokenDisplayByAssetIds: vi.fn(() =>
      Promise.resolve(
        new Map([
          [
            'nep141:btc.omft.near',
            {
              symbol: 'BTC',
              icon: '/static/icons/tokens/nep141%3Abtc.omft.near.svg',
            },
          ],
          ['nep141:eth.omft.near', { symbol: 'ETH' }],
          ['nep141:sol.omft.near', { symbol: 'SOL' }],
        ]),
      ),
    ),
    computeInvestmentAccounting: vi.fn(() =>
      Promise.resolve({
        asOf: new Date('2026-03-02T00:00:00.000Z'),
        byInvestmentId: new Map([
          [
            investmentId,
            {
              investmentId,
              investedUsd: 10_000,
              proceedsUsd: 0,
              currentValueUsd: 12_340,
              pnlUsd: 2_340,
              pnlPct: 23.4,
              holdingsByAssetId: {},
            },
          ],
        ]),
      }),
    ),
    getOrSetCache: vi.fn(({ factory }) => factory()),
    renderInvestmentOgPng: vi.fn(
      () =>
        new Uint8Array([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03,
        ]),
    ),
    renderInvestmentOgFallbackPng: vi.fn(() => renderInvestmentOgFallbackPng()),
    logError: vi.fn(),
    ...overrides,
  }
}

describe('api.og.investment.$id', () => {
  it('returns 404 when investment is missing', async () => {
    const deps = makeDeps({
      getInvestmentById: vi.fn(() => Promise.resolve(null)),
    })

    const res = await renderInvestmentOgResponse('missing', deps)
    expect(res.status).toBe(404)
    expect(deps.renderInvestmentOgFallbackPng).not.toHaveBeenCalled()
  })

  it('returns image/png even when investment lookup throws', async () => {
    const deps = makeDeps({
      getInvestmentById: vi.fn(() => Promise.reject(new Error('db down'))),
    })

    const res = await renderInvestmentOgResponse('left-curve', deps)
    const body = new Uint8Array(await res.arrayBuffer())

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-request-id')).toEqual(expect.any(String))
    expect(body.length).toBeGreaterThan(0)
    expect(deps.renderInvestmentOgFallbackPng).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'investment_og_fallback',
        stage: 'investment_lookup',
        investmentId: 'left-curve',
        requestId: expect.any(String),
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
      }),
    )
  })

  it('continues rendering when token metadata lookup fails', async () => {
    const deps = makeDeps({
      getTokenDisplayByAssetIds: vi.fn(() =>
        Promise.reject(new Error('metadata down')),
      ),
    })

    const res = await renderInvestmentOgResponse('left-curve', deps)

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(deps.renderInvestmentOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({
            assetId: 'nep141:btc.omft.near',
            symbol: 'BTC',
          }),
        ]),
      }),
    )
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'investment_og_token_meta_failed',
        stage: 'metadata_fetch',
        investmentId: 'left-curve',
        requestId: expect.any(String),
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
      }),
    )
  })

  it('continues rendering when accounting lookup fails', async () => {
    const deps = makeDeps({
      computeInvestmentAccounting: vi.fn(() =>
        Promise.reject(new Error('accounting down')),
      ),
    })

    const res = await renderInvestmentOgResponse('left-curve', deps)

    expect(res.status).toBe(200)
    expect(deps.renderInvestmentOgPng).toHaveBeenCalledWith(
      expect.objectContaining({
        investedUsd: '0.00',
        valueUsd: '0.00',
        pnlUsd: '0.00',
        pnlPct: '0.00',
      }),
    )
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'investment_og_accounting_failed',
        stage: 'accounting_fetch',
        investmentId: 'left-curve',
        requestId: expect.any(String),
        domain: 'SYSTEM',
        reason: 'UNEXPECTED',
      }),
    )
  })

  it('returns fallback image when PNG render throws', async () => {
    const deps = makeDeps({
      renderInvestmentOgPng: vi.fn(() => {
        throw new Error('render failed')
      }),
    })

    const res = await renderInvestmentOgResponse('left-curve', deps)
    const body = new Uint8Array(await res.arrayBuffer())

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(body.length).toBeGreaterThan(0)
    expect(deps.renderInvestmentOgFallbackPng).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'investment_og_fallback',
        stage: 'render',
        investmentId: 'left-curve',
      }),
    )
  })
})
