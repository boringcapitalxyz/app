import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  afterEach(() => {
    vi.useRealTimers()
  })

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

  it('renders feed items and toggles bucket detail from the BUCKET header', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-20T00:00:00.000Z'))

    queryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          id: 'order-1',
          type: 'BUCKET_ORDER',
          createdAt: new Date('2026-02-19T23:59:55.000Z'),
          actorAccountId: 'user.one',
          actorChainType: 'near',
          actorAddress: 'alice.near',
          bucketId: 'bucket-alpha',
          bucketName: 'ALPHA',
          bucketCompositionLegs: [
            {
              assetId: 'nep141:btc.omft.near',
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
              amount: '1',
            },
            {
              assetId: 'nep141:eth.omft.near',
              symbol: 'ETH',
              icon: 'https://example.com/eth.png',
              amount: '1',
            },
          ],
          orderSoldLegs: [
            {
              assetId: 'nep141:btc.omft.near',
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
              amountIn: '10',
            },
          ],
          investmentId: 'investment-1',
          orderId: 'order-1',
          orderKind: 'INVEST',
          orderSpendAmount: '10',
          orderFundingTokenId: 'nep141:usdt.tether-token.near',
          orderFundingTokenSymbol: 'USDT',
          orderFundingTokenIcon: 'https://example.com/usdt.png',
          orderStatus: 'SUCCESS',
          performance: {
            startAt: new Date('2026-02-19T00:00:00.000Z'),
            startValueUsd: 100,
            endAt: new Date('2026-02-20T00:00:00.000Z'),
            endValueUsd: 110,
            returnPct: 0.1,
          },
        },
        {
          id: 'order-2',
          type: 'BUCKET_ORDER',
          createdAt: new Date('2026-02-19T23:58:00.000Z'),
          actorAccountId: 'user.two',
          actorChainType: 'unknown',
          actorAddress: '0xabc0000000000000000000000000000000000123',
          bucketId: 'bucket-beta',
          bucketName: 'BETA',
          bucketCompositionLegs: [
            {
              assetId: 'nep141:btc.omft.near',
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
              amount: '0.5',
            },
          ],
          orderSoldLegs: [
            {
              assetId: 'nep141:btc.omft.near',
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
              amountIn: '0.5',
            },
            {
              assetId: 'nep141:eth.omft.near',
              symbol: 'ETH',
              icon: 'https://example.com/eth.png',
              amountIn: '1.25',
            },
          ],
          investmentId: 'investment-2',
          orderId: 'order-2',
          orderKind: 'EXIT',
          orderSpendAmount: '22',
          orderFundingTokenId: 'nep141:usdc.fakes.near',
          orderFundingTokenSymbol: 'USDC',
          orderFundingTokenIcon: 'https://example.com/usdc.png',
          orderStatus: 'FAILED',
          performance: null,
        },
      ],
    }

    render(<FeedPage />)

    const headers = screen.getAllByRole('columnheader')
    expect(headers).toHaveLength(5)
    expect(headers[0]?.textContent ?? '').toContain('TIME')
    expect(headers[1]?.textContent ?? '').toContain('BUCKET')
    expect(headers[2]?.textContent ?? '').toContain('PNL')
    expect(headers[3]?.textContent ?? '').toContain('WALLET')
    expect(headers[4]?.textContent ?? '').toContain('ACTION')

    screen.getByText('5s')
    screen.getByText('2m')
    screen.getByText('+10.00%')
    screen.getByText('—')
    expect(screen.queryByText('(+10.00%)')).toBeNull()
    expect(screen.queryByText('(—)')).toBeNull()
    screen.getByText('alice.near')
    screen.getByAltText('NEAR chain')
    expect(screen.queryByAltText('UNKNOWN chain')).toBeNull()
    expect(screen.getAllByRole('link', { name: 'COPY' })).toHaveLength(2)
    expect(screen.getAllByRole('link', { name: 'VIEW' })).toHaveLength(2)

    screen.getByAltText('USDT token')
    screen.getByAltText('USDC token')
    expect(screen.queryByText(/^USDT$/)).toBeNull()
    expect(screen.queryByText(/^USDC$/)).toBeNull()
    expect(screen.queryByAltText('BTC token')).toBeNull()
    expect(screen.queryByAltText('ETH token')).toBeNull()
    expect(screen.queryByText(/^BTC$/)).toBeNull()
    expect(screen.queryByText(/^ETH$/)).toBeNull()

    const dataRows = screen.getAllByRole('row').slice(1)
    const alphaRowText = dataRows[0]?.textContent ?? ''
    expect(alphaRowText.indexOf('ALPHA')).toBeGreaterThanOrEqual(0)
    expect(alphaRowText.indexOf('10')).toBeGreaterThanOrEqual(0)
    expect(alphaRowText.indexOf('10')).toBeLessThan(
      alphaRowText.indexOf('ALPHA'),
    )

    const betaRowText = dataRows[1]?.textContent ?? ''
    expect(betaRowText.indexOf('BETA')).toBeGreaterThanOrEqual(0)
    expect(betaRowText.indexOf('22')).toBeGreaterThanOrEqual(0)
    expect(betaRowText.indexOf('BETA')).toBeLessThan(betaRowText.indexOf('22'))

    const orderToggleButton = screen.getByRole('button', {
      name: 'Toggle bucket detail',
    })
    const orderToggleIcon = orderToggleButton.querySelector(
      'span[aria-hidden="true"]',
    )
    expect(orderToggleIcon).not.toBeNull()
    expect(orderToggleIcon?.className).toContain('icon-[lucide--eye]')
    fireEvent.click(orderToggleButton)
    const toggledOrderToggleIcon = screen
      .getByRole('button', { name: 'Toggle bucket detail' })
      .querySelector('span[aria-hidden="true"]')
    expect(toggledOrderToggleIcon).not.toBeNull()
    expect(toggledOrderToggleIcon?.className).toContain(
      'icon-[lucide--eye-off]',
    )

    expect(screen.getAllByText('BTC')).toHaveLength(2)
    expect(screen.getAllByText('ETH')).toHaveLength(2)
    expect(screen.queryByText('1.25')).toBeNull()
    expect(screen.getAllByAltText('BTC token')).toHaveLength(2)
    expect(screen.getAllByAltText('ETH token')).toHaveLength(2)

    const alphaDetailRowText = dataRows[0]?.textContent ?? ''
    expect(alphaDetailRowText.indexOf('BTC')).toBeGreaterThanOrEqual(0)
    expect(alphaDetailRowText.indexOf('10')).toBeGreaterThanOrEqual(0)
    expect(alphaDetailRowText.indexOf('10')).toBeLessThan(
      alphaDetailRowText.indexOf('BTC'),
    )

    const betaDetailRowText = dataRows[1]?.textContent ?? ''
    expect(betaDetailRowText.indexOf('BTC')).toBeGreaterThanOrEqual(0)
    expect(betaDetailRowText.indexOf('22')).toBeGreaterThanOrEqual(0)
    expect(betaDetailRowText.indexOf('BTC')).toBeLessThan(
      betaDetailRowText.indexOf('22'),
    )
  })

  it('renders rebalance feed rows as sell-to-buy composition changes', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-20T00:00:00.000Z'))

    queryResultMock = {
      isLoading: false,
      error: null,
      data: [
        {
          id: 'order-3',
          type: 'BUCKET_ORDER',
          createdAt: new Date('2026-02-19T23:54:00.000Z'),
          actorAccountId: 'user.three',
          actorChainType: 'near',
          actorAddress: 'rebalance.near',
          bucketId: 'bucket-gamma',
          bucketName: 'GAMMA',
          bucketCompositionLegs: [
            {
              assetId: 'nep141:eth.omft.near',
              symbol: 'ETH',
              icon: 'https://example.com/eth.png',
              amount: '0.5',
            },
          ],
          orderSoldLegs: [
            {
              assetId: 'nep141:btc.omft.near',
              symbol: 'BTC',
              icon: 'https://example.com/btc.png',
              amountIn: '0.25',
            },
          ],
          investmentId: 'investment-3',
          orderId: 'order-3',
          orderKind: 'REBALANCE',
          orderSpendAmount: '777.777',
          orderFundingTokenId: 'nep141:usdc.fakes.near',
          orderFundingTokenSymbol: 'USDC',
          orderFundingTokenIcon: 'https://example.com/usdc.png',
          orderStatus: 'SUCCESS',
          performance: null,
        },
      ],
    }

    render(<FeedPage />)

    const rebalanceRow = screen.getAllByRole('row')[1]
    expect(String(rebalanceRow.textContent)).toContain('GAMMA [SELL]')
    expect(String(rebalanceRow.textContent)).toContain('GAMMA [BUY]')
    expect(String(rebalanceRow.textContent)).not.toContain('777.777')
    expect(screen.queryByAltText('USDC token')).toBeNull()

    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle bucket detail' }),
    )

    screen.getByText('BTC')
    screen.getByText('ETH')
    expect(screen.getByAltText('BTC token')).toBeTruthy()
    expect(screen.getByAltText('ETH token')).toBeTruthy()
  })
})
