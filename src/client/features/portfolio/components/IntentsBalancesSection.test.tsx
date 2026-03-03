import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { IntentsBalancesSection } from './IntentsBalancesSection'

import type { DepositToken } from '@/client/features/deposit'

let walletMock: any
let withdrawModalProps: any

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

vi.mock('./IntentsBalanceWithdrawModal', () => ({
  IntentsBalanceWithdrawModal: (props: any) => {
    withdrawModalProps = props
    return props.isOpen ? (
      <div data-testid="intents-withdraw-modal">Withdraw modal</div>
    ) : null
  },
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
    withdrawModalProps = null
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

    expect(screen.getAllByText('($1.50)')).toHaveLength(1)
    expect(screen.getAllByText('($1.00)')).toHaveLength(1)
    expect(screen.getAllByText('—')).toHaveLength(1)
    expect(
      screen.queryByText('($1.50)', { selector: 'span.ml-auto' }),
    ).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(3)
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

  it('groups by token and only shows chain labels for multi-chain tokens', () => {
    const tokens: Array<DepositToken> = [
      makeToken({
        id: 'usdc-near',
        symbol: 'USDC',
        blockchain: 'near',
        priceUsd: 1,
      }),
      makeToken({
        id: 'usdc-sol',
        symbol: 'USDC',
        blockchain: 'sol',
        priceUsd: 1,
      }),
      makeToken({
        id: 'usdt-near',
        symbol: 'USDT',
        blockchain: 'near',
        priceUsd: 1,
      }),
    ]

    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens,
          balancesByTokenId: {
            'usdc-near': '3000000',
            'usdc-sol': '2000000',
            'usdt-near': '1000000',
          },
          errors: [],
          isLoading: false,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    const usdcHeading = screen.getByText('USDC')
    const usdtHeading = screen.getByText('USDT')
    const nearChain = screen.getByText('NEAR')
    const solChain = screen.getByText('SOL')

    screen.getByText('($5.00)', { selector: 'span.ml-auto' })
    expect(screen.getAllByText('($3.00)').length).toBeGreaterThan(0)
    expect(screen.getAllByText('($2.00)').length).toBeGreaterThan(0)
    expect(screen.getAllByText('($1.00)')).toHaveLength(1)
    expect(
      screen.queryByText('($1.00)', { selector: 'span.ml-auto' }),
    ).toBeNull()

    expect(
      usdcHeading.compareDocumentPosition(usdtHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    expect(
      nearChain.compareDocumentPosition(solChain) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    expect(screen.getAllByText('NEAR')).toHaveLength(1)
    expect(screen.getAllByText('SOL')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(3)
  })

  it('opens withdraw modal from a row action', () => {
    const tokens: Array<DepositToken> = [
      makeToken({ id: 'usdc-near', symbol: 'USDC', blockchain: 'near' }),
    ]

    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens,
          balancesByTokenId: {
            'usdc-near': '3000000',
          },
          errors: [],
          isLoading: false,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))

    screen.getByTestId('intents-withdraw-modal')
    expect(withdrawModalProps?.originToken?.id).toBe('usdc-near')
    expect(withdrawModalProps?.originBalanceBase).toBe(3000000n)
    expect(withdrawModalProps?.intentsAccountId).toBe('alice.near')
  })
})
