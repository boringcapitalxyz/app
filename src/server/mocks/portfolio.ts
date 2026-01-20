import type { Benchmarks, Holding, PnLSummary } from '@/domain/types'

export function getMockHoldings(): Array<Holding> {
  return [
    {
      assetId: 'nep141:btc.omft.near',
      symbol: 'BTC',
      amount: '0.0123',
      avgCostUsd: '41000.00',
      valueUsd: '520.00',
    },
    {
      assetId: 'nep141:eth.omft.near',
      symbol: 'ETH',
      amount: '0.42',
      avgCostUsd: '2100.00',
      valueUsd: '980.00',
    },
  ]
}

export function getMockPnL(): PnLSummary {
  return {
    costBasisUsd: '1400.00',
    valueUsd: '1500.00',
    pnlUsd: '100.00',
    pnlPct: '7.14',
  }
}

export function getMockBenchmarks(): Benchmarks {
  const now = Date.now()
  const days = 30

  const btc: Benchmarks['btc'] = []
  const sp500: Benchmarks['sp500'] = []

  for (let i = days - 1; i >= 0; i--) {
    const t = new Date(now - i * 24 * 60 * 60 * 1000)
    btc.push({ t, valueUsd: 40_000 + Math.sin(i / 4) * 2_000 })
    sp500.push({ t, valueUsd: 5_000 + Math.sin(i / 6) * 100 })
  }

  return { btc, sp500 }
}
