import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FeedPage } from './FeedPage'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type * as ReactRouter from '@tanstack/react-router'

let walletMock: any
let queryResultMock: any
const feedQueryInputCalls: Array<{ accountId?: string; limit: number }> = []
const useQueryCalls: Array<Record<string, unknown>> = []

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useQuery: (options: Record<string, unknown>) => {
      useQueryCalls.push(options)
      return queryResultMock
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

vi.mock('@/client/integrations/wallet', () => ({
  useAccount: () => ({
    mode: 'wallet',
    canSign: true,
    canMutate: true,
    canAuthenticate: true,
    viewAs: null,
    clearViewAs: vi.fn(),
    invalidViewAsMessage: null,
    effectiveState: {},
    connectedWalletState: {},
    wallet: walletMock,
  }),
  useWallet: () => walletMock,
}))

const trpcMock = {
  feed: {
    list: {
      queryOptions: (input: { accountId?: string; limit: number }) => {
        feedQueryInputCalls.push(input)
        return {
          queryKey: ['feed.list', input.accountId ?? 'global', input.limit],
          queryFn: () => Promise.resolve([]),
        }
      },
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

describe('FeedPage', () => {
  beforeEach(() => {
    walletMock = {
      state: {
        chainType: undefined,
        address: undefined,
      },
    }
    queryResultMock = {
      isLoading: false,
      error: null,
      data: [],
    }
    feedQueryInputCalls.length = 0
    useQueryCalls.length = 0
  })

  it('defaults to global feed and requests unfiltered data', () => {
    render(<FeedPage />)

    const globalButton = screen.getByRole('tab', { name: 'GLOBAL' })
    const mineButton = screen.getByRole('tab', { name: 'MY FEED' })
    expect(globalButton.getAttribute('aria-selected')).toBe('true')
    expect(mineButton.getAttribute('aria-selected')).toBe('false')

    screen.getByText('No recent activity yet.')
    expect(feedQueryInputCalls.at(-1)?.limit).toBe(25)
    expect(feedQueryInputCalls.at(-1)?.accountId).toBeUndefined()
    expect(useQueryCalls.at(-1)?.enabled).toBe(true)
  })

  it('disables my feed query when there is no derivable wallet identity', () => {
    render(<FeedPage />)

    fireEvent.click(screen.getByRole('tab', { name: 'MY FEED' }))

    screen.getByText('Connect your wallet to view your feed.')
    expect(feedQueryInputCalls.at(-1)?.accountId).toBeUndefined()
    expect(useQueryCalls.at(-1)?.enabled).toBe(false)
  })

  it('uses non-NEAR wallet identity for my feed filtering', () => {
    walletMock = {
      state: {
        chainType: 'evm',
        address: '0xAbCd000000000000000000000000000000000123',
      },
    }

    render(<FeedPage />)

    fireEvent.click(screen.getByRole('tab', { name: 'MY FEED' }))

    screen.getByText('No recent activity yet.')
    expect(feedQueryInputCalls.at(-1)?.accountId).toBe(
      '0xabcd000000000000000000000000000000000123',
    )
    expect(useQueryCalls.at(-1)?.enabled).toBe(true)
  })
})
