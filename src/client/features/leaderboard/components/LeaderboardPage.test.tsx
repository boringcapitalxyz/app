import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LeaderboardPage } from './LeaderboardPage'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'
import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'

let leaderboardQueryResultMock: any
let walletLeaderboardQueryResultMock: any
let bucketsQueryResultMock: any
const investmentQueryInputCalls: Array<{
  mode: 'ALL' | 'REALISED' | 'VALUE' | 'PAPER'
  limit: number
}> = []
const walletQueryInputCalls: Array<{ limit: number }> = []

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useQuery: (options: Record<string, unknown>) => {
      const queryKey = options.queryKey
      if (
        Array.isArray(queryKey) &&
        typeof queryKey[0] === 'string' &&
        queryKey[0].startsWith('buckets.list')
      ) {
        return bucketsQueryResultMock
      }

      if (
        Array.isArray(queryKey) &&
        typeof queryKey[0] === 'string' &&
        queryKey[0].startsWith('leaderboard.listWallets')
      ) {
        return walletLeaderboardQueryResultMock
      }

      return leaderboardQueryResultMock
    },
  }
})

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof ReactRouter>(
    '@tanstack/react-router',
  )

  return {
    ...actual,
    Link: ({ children, to }: { children: ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  }
})

const trpcMock = {
  leaderboard: {
    list: {
      queryOptions: (input: {
        mode: 'ALL' | 'REALISED' | 'VALUE' | 'PAPER'
        limit: number
      }) => {
        investmentQueryInputCalls.push(input)
        return {
          queryKey: ['leaderboard.list', input.mode, input.limit],
          queryFn: () => Promise.resolve([]),
        }
      },
    },
    listWallets: {
      queryOptions: (input: { limit: number }) => {
        walletQueryInputCalls.push(input)
        return {
          queryKey: ['leaderboard.listWallets', input.limit],
          queryFn: () => Promise.resolve([]),
        }
      },
    },
  },
  buckets: {
    list: {
      queryOptions: () => ({
        queryKey: ['buckets.list'],
        queryFn: () => Promise.resolve([]),
      }),
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

describe('LeaderboardPage', () => {
  beforeEach(() => {
    investmentQueryInputCalls.length = 0
    walletQueryInputCalls.length = 0
    leaderboardQueryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }
    walletLeaderboardQueryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }
    bucketsQueryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }
  })

  it('defaults to ALL mode and requests leaderboard data', () => {
    render(<LeaderboardPage />)

    const allTab = screen.getByRole('tab', { name: 'ALL' })
    expect(allTab.getAttribute('aria-selected')).toBe('true')
    expect(investmentQueryInputCalls.at(-1)).toEqual({
      mode: 'ALL',
      limit: 100,
    })
    screen.getByText('No leaderboard entries yet.')
  })

  it('changes query mode when switching tabs', () => {
    render(<LeaderboardPage />)

    fireEvent.click(screen.getByRole('tab', { name: 'REALISED' }))
    expect(investmentQueryInputCalls.at(-1)).toEqual({
      mode: 'REALISED',
      limit: 100,
    })

    fireEvent.click(screen.getByRole('tab', { name: 'VALUE' }))
    expect(investmentQueryInputCalls.at(-1)).toEqual({
      mode: 'VALUE',
      limit: 100,
    })

    fireEvent.click(screen.getByRole('tab', { name: 'PAPER' }))
    expect(investmentQueryInputCalls.at(-1)).toEqual({
      mode: 'PAPER',
      limit: 100,
    })

    fireEvent.click(screen.getByRole('tab', { name: 'WALLET' }))
    expect(walletQueryInputCalls.at(-1)).toEqual({ limit: 100 })
  })

  it('renders leaderboard rows with wallet chain icon, bucket toggle, and action buttons', () => {
    leaderboardQueryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          investmentId: 'investment-1',
          intentsAccountId: 'user.near',
          actorChainType: 'near',
          actorAddress: 'user.near',
          bucketId: 'left-curve',
          bucketName: 'LEFT CURVE',
          status: 'RUNNING',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          openAt: new Date('2026-01-01T00:00:00.000Z'),
          closeAt: undefined,
          investedUsd: '200.00',
          valueUsd: '224.60',
          pnlUsd: '24.60',
          pnlPct: '12.30',
        },
      ],
    }
    bucketsQueryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          id: 'left-curve',
          name: 'LEFT CURVE',
          description: 'A test bucket',
          riskTag: 'custom',
          benchmarkIds: ['bitcoin'],
          components: [
            {
              assetId: 'nep141:btc.omft.near',
              weightBps: 5000,
              token: {
                symbol: 'BTC',
                icon: 'https://example.com/btc.png',
              },
            },
            {
              assetId: 'nep141:eth.omft.near',
              weightBps: 5000,
              token: {
                symbol: 'ETH',
                icon: 'https://example.com/eth.png',
              },
            },
          ],
        },
      ],
    }

    render(<LeaderboardPage />)

    screen.getByRole('columnheader', { name: 'WALLET' })
    screen.getByRole('columnheader', { name: 'BUCKET' })
    expect(
      screen.queryByRole('columnheader', { name: 'VALUE (USD)' }),
    ).toBeNull()
    screen.getByRole('columnheader', { name: 'PnL (USD)' })
    screen.getByRole('columnheader', { name: 'PnL %' })
    screen.getByRole('columnheader', { name: 'ACTION' })
    screen.getByText('LEFT CURVE')
    screen.getByText('+$24.60')
    screen.getByText('+12.30%')
    screen.getByText('RUNNING')
    screen.getByAltText('NEAR chain')
    screen.getByRole('link', { name: 'VIEW' })
    screen.getByRole('link', { name: 'COPY' })

    fireEvent.click(screen.getByRole('tab', { name: 'VALUE' }))
    screen.getByRole('columnheader', { name: 'VALUE (USD)' })
    screen.getByText('$224.60')

    expect(screen.queryByText(/^BTC$/)).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle bucket detail' }),
    )
    screen.getByText('BTC')
    screen.getByText('ETH')
    screen.getByAltText('BTC token')
    screen.getByAltText('ETH token')
  })

  it('renders absolute pnl fallback as 0 when pnlUsd is non-numeric', () => {
    leaderboardQueryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          investmentId: 'investment-2',
          intentsAccountId: 'user.unknown',
          actorChainType: 'unknown',
          actorAddress: 'user.unknown',
          bucketId: 'hidden-bucket',
          bucketName: 'HIDDEN BUCKET',
          status: 'OPEN',
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
          openAt: new Date('2026-01-02T00:00:00.000Z'),
          closeAt: undefined,
          investedUsd: 'N/A',
          valueUsd: 'N/A',
          pnlUsd: 'N/A',
          pnlPct: '20.00',
        },
      ],
    }
    bucketsQueryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }

    render(<LeaderboardPage />)

    screen.getByRole('columnheader', { name: 'PnL (USD)' })
    screen.getByText('0')
    screen.getByText('+20.00%')
  })

  it('renders wallet tab rows and wallet-specific columns', () => {
    walletLeaderboardQueryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          intentsAccountId: 'wallet.near',
          actorChainType: 'near',
          actorAddress: 'wallet.near',
          investmentCount: 3,
          runningCount: 1,
          closedCount: 2,
          investedUsd: '225.00',
          valueUsd: '240.00',
          pnlUsd: '15.00',
          pnlPct: '6.67',
          latestActivityAt: new Date('2026-01-04T00:00:00.000Z'),
        },
      ],
    }

    render(<LeaderboardPage />)
    fireEvent.click(screen.getByRole('tab', { name: 'WALLET' }))

    screen.getByRole('columnheader', { name: 'WALLET' })
    screen.getByRole('columnheader', { name: 'INVESTED (USD)' })
    screen.getByRole('columnheader', { name: 'VALUE (USD)' })
    screen.getByRole('columnheader', { name: 'PnL (USD)' })
    screen.getByRole('columnheader', { name: 'PnL %' })
    screen.getByRole('columnheader', { name: 'INVESTMENTS' })
    expect(screen.queryByRole('columnheader', { name: 'BUCKET' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'ACTION' })).toBeNull()
    screen.getByText('$225.00')
    screen.getByText('$240.00')
    screen.getByText('+$15.00')
    screen.getByText('+6.67%')
    screen.getByText('3')
    expect(walletQueryInputCalls.at(-1)).toEqual({ limit: 100 })
  })

  it('renders query errors', () => {
    leaderboardQueryResultMock = {
      isLoading: false,
      error: toAppErrorError(
        createClientAppError({
          domain: 'SYSTEM',
          reason: 'UNEXPECTED',
          userMessage: 'failed to load leaderboard',
        }),
      ),
      data: undefined,
    }

    render(<LeaderboardPage />)

    screen.getByText('failed to load leaderboard')
  })
})
