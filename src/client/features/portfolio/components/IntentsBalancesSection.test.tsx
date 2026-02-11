import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { IntentsBalancesSection } from './IntentsBalancesSection'

import type { DepositToken } from '@/client/features/deposit'

let walletMock: any

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => walletMock,
}))

function makeToken(overrides: Partial<DepositToken>): DepositToken {
  return {
    id: 'token-1',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'near',
    ...overrides,
  }
}

describe('IntentsBalancesSection', () => {
  beforeEach(() => {
    walletMock = {
      state: {
        address: 'alice.near',
        chainType: 'near',
      },
    }
  })

  it('renders per-token USD values and falls back when price is unavailable', () => {
    const tokens: Array<DepositToken> = [
      makeToken({ id: 'usdc.near', symbol: 'USDC', priceUsd: 1 }),
      makeToken({ id: 'usdt.near', symbol: 'USDT', priceUsd: 0.5 }),
      makeToken({ id: 'wrap.near', symbol: 'WRAP' }),
    ]

    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens,
          balancesByTokenId: {
            'usdc.near': '1500000',
            'usdt.near': '2000000',
            'wrap.near': '1000000',
          },
          errors: [],
          isLoading: false,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    screen.getByText('($2.50)')
    screen.getByText('($1.50)')
    screen.getByText('($1.00)')
    screen.getByText('—')
  })

  it('shows only non-zero token balances', () => {
    const tokens: Array<DepositToken> = [
      makeToken({ id: 'usdc.near', symbol: 'USDC', priceUsd: 1 }),
      makeToken({ id: 'zero.near', symbol: 'ZERO', priceUsd: 5 }),
    ]

    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens,
          balancesByTokenId: {
            'usdc.near': '1000000',
            'zero.near': '0',
          },
          errors: [],
          isLoading: false,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    screen.getByText('USDC')
    expect(screen.queryByText('ZERO')).toBeNull()
  })

  it('sorts chains and tokens by USD value descending', () => {
    const tokens: Array<DepositToken> = [
      makeToken({
        id: 'near-low',
        symbol: 'NEAR_LOW',
        blockchain: 'near',
        priceUsd: 1,
      }),
      makeToken({
        id: 'near-high',
        symbol: 'NEAR_HIGH',
        blockchain: 'near',
        priceUsd: 1,
      }),
      makeToken({
        id: 'sol-mid',
        symbol: 'SOL_MID',
        blockchain: 'sol',
        priceUsd: 1,
      }),
    ]

    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens,
          balancesByTokenId: {
            'near-low': '1000000',
            'near-high': '3000000',
            'sol-mid': '2000000',
          },
          errors: [],
          isLoading: false,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    const nearHeading = screen.getByText('NEAR')
    const solHeading = screen.getByText('SOL')
    screen.getByText('($4.00)', { selector: 'span.ml-auto' })
    screen.getByText('($2.00)', { selector: 'span.ml-auto' })
    expect(
      nearHeading.compareDocumentPosition(solHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const nearHigh = screen.getByText('NEAR_HIGH')
    const nearLow = screen.getByText('NEAR_LOW')
    expect(
      nearHigh.compareDocumentPosition(nearLow) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})
