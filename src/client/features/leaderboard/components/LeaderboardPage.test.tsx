import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LeaderboardPage } from './LeaderboardPage'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'

let queryResultMock: any
const queryInputCalls: Array<{
  mode: 'ALL' | 'REALISED' | 'VALUE'
  limit: number
}> = []

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useQuery: () => queryResultMock,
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
        mode: 'ALL' | 'REALISED' | 'VALUE'
        limit: number
      }) => {
        queryInputCalls.push(input)
        return {
          queryKey: ['leaderboard.list', input.mode, input.limit],
          queryFn: () => Promise.resolve([]),
        }
      },
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

describe('LeaderboardPage', () => {
  beforeEach(() => {
    queryInputCalls.length = 0
    queryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }
  })

  it('defaults to ALL mode and requests leaderboard data', () => {
    render(<LeaderboardPage />)

    const allTab = screen.getByRole('tab', { name: 'ALL' })
    expect(allTab.getAttribute('aria-selected')).toBe('true')
    expect(queryInputCalls.at(-1)).toEqual({ mode: 'ALL', limit: 100 })
    screen.getByText('No leaderboard entries yet.')
  })

  it('changes query mode when switching tabs', () => {
    render(<LeaderboardPage />)

    fireEvent.click(screen.getByRole('tab', { name: 'REALISED' }))
    expect(queryInputCalls.at(-1)).toEqual({ mode: 'REALISED', limit: 100 })

    fireEvent.click(screen.getByRole('tab', { name: 'VALUE' }))
    expect(queryInputCalls.at(-1)).toEqual({ mode: 'VALUE', limit: 100 })
  })

  it('renders leaderboard rows', () => {
    queryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          investmentId: 'investment-1',
          intentsAccountId: 'user.near',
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

    render(<LeaderboardPage />)

    screen.getByText('LEFT CURVE')
    screen.getByText('+12.30%')
    screen.getByText('RUNNING')
  })

  it('renders query errors', () => {
    queryResultMock = {
      isLoading: false,
      error: new Error('failed to load leaderboard'),
      data: undefined,
    }

    render(<LeaderboardPage />)

    screen.getByText('failed to load leaderboard')
  })
})
