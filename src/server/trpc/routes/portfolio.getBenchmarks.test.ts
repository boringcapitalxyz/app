import { beforeEach, describe, expect, it, vi } from 'vitest'

import { portfolioRouter } from './portfolio'

import { createTRPCContext } from '@/server/trpc/context'
import { createTRPCRouter } from '@/server/trpc/init'

const { getPortfolioBenchmarksMock } = vi.hoisted(() => ({
  getPortfolioBenchmarksMock: vi.fn(),
}))

vi.mock('@/server/services/marketData', () => ({
  getBucketComparison: vi.fn(),
  getBucketSeries: vi.fn(),
  getPortfolioBenchmarks: getPortfolioBenchmarksMock,
}))

function makeTestContext() {
  const request = new Request('http://localhost/trpc', {
    headers: {
      host: 'example.com',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'example.com',
    },
  })
  return createTRPCContext({ request, resHeaders: new Headers() })
}

describe('portfolioRouter.getBenchmarks', () => {
  beforeEach(() => {
    getPortfolioBenchmarksMock.mockReset()
    getPortfolioBenchmarksMock.mockResolvedValue({
      btc: [],
      sp500: [],
      gold: [],
    })
  })

  it('uses defaults when input is omitted', async () => {
    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    const res = await caller.portfolio.getBenchmarks()

    expect(getPortfolioBenchmarksMock).toHaveBeenCalledWith({
      days: 365,
      interval: 'day',
    })
    expect(res).toEqual({ btc: [], sp500: [], gold: [] })
  })

  it('forwards requested day/hour inputs', async () => {
    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.portfolio.getBenchmarks({
      days: 30,
      interval: 'hour',
    })

    expect(getPortfolioBenchmarksMock).toHaveBeenCalledWith({
      days: 30,
      interval: 'hour',
    })
  })

  it('clamps day input to the supported range', async () => {
    const trpc = createTRPCRouter({ portfolio: portfolioRouter })
    const caller = trpc.createCaller(makeTestContext())

    await caller.portfolio.getBenchmarks({
      days: 500,
      interval: 'day',
    })

    expect(getPortfolioBenchmarksMock).toHaveBeenCalledWith({
      days: 365,
      interval: 'day',
    })
  })
})
