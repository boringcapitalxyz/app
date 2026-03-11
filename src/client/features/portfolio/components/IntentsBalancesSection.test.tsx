import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { IntentsBalancesSection } from './IntentsBalancesSection'

import type { DepositToken } from '@/client/features/deposit'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'

let walletMock: any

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
  IntentsBalanceWithdrawModal: ({
    isOpen,
    originToken,
    onClose,
  }: {
    isOpen: boolean
    originToken: DepositToken | null
    onClose: () => void
  }) =>
    isOpen ? (
      <div data-testid="withdraw-modal">
        <span>{originToken?.id ?? 'missing'}</span>
        <button type="button" onClick={onClose}>
          Close withdraw modal
        </button>
      </div>
    ) : null,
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
          error: null,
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
          error: null,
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
          error: null,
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

  it('opens and closes the withdraw modal for the selected balance', () => {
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
          error: null,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    screen.getByTestId('withdraw-modal')
    screen.getByText('usdc-near')

    fireEvent.click(
      screen.getByRole('button', { name: 'Close withdraw modal' }),
    )
    expect(screen.queryByTestId('withdraw-modal')).toBeNull()
  })

  it('renders structured top-level errors', () => {
    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens: [makeToken({ id: 'bad.near', symbol: 'BAD', priceUsd: 1 })],
          balancesByTokenId: {
            'bad.near': '0',
          },
          errors: [],
          isLoading: false,
          error: presentAppError(
            createClientAppError({
              domain: 'WALLET',
              reason: 'BALANCE_UNAVAILABLE',
              debug: { requestId: 'req-top-1', retryable: true },
            }),
          ),
          errorMessage: 'Balance is temporarily unavailable.',
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    screen.getByText('Balance is temporarily unavailable.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-top-1')
  })

  it('renders structured per-token errors', () => {
    render(
      <IntentsBalancesSection
        intents={{
          intentsAccountId: 'alice.near',
          tokens: [makeToken({ id: 'bad.near', symbol: 'BAD', priceUsd: 1 })],
          balancesByTokenId: {
            'bad.near': '0',
          },
          errors: [
            {
              tokenId: 'bad.near',
              error: presentAppError(
                createClientAppError({
                  domain: 'WALLET',
                  reason: 'BALANCE_QUERY_FAILED',
                  debug: { requestId: 'req-token-1', retryable: true },
                }),
              ),
            },
          ],
          isLoading: false,
          error: null,
          errorMessage: null,
          refetch: () => Promise.resolve(),
        }}
      />,
    )

    fireEvent.click(screen.getByText(/Some balances failed to load/i))
    screen.getByText(
      (_, element) =>
        element instanceof HTMLLIElement &&
        element.textContent.includes('bad.near'),
    )
    screen.getByText('Balance lookup failed. Try again.')
    screen.getByText('You can retry this request.')
    screen.getByText('Request: req-token-1')
  })
})
