import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DepositQuote } from '../types'

let walletMock: any
let accountMock: any
let quoteDataMock: DepositQuote | null
let requestQuoteMock: any
let requestQuoteAsyncMock: any
let quoteResetMock: any
let sendDepositMock: any
let resetSendStateMock: any
let resetStatusMock: any
let depositStatusMock: any

const trpcMock = {
  deposit: {
    tokens: {
      queryOptions: () => ({
        queryKey: ['deposit.tokens'],
        queryFn: () => [],
      }),
    },
  },
  wallet: {
    getIntentsTokenBalances: {
      queryKey: (_input?: unknown) => ['wallet.getIntentsTokenBalances'],
      queryOptions: () => ({
        queryKey: ['wallet.intentsTokenBalances'],
        queryFn: () => ({ balances: {} }),
      }),
    },
    getIntentsOwnedTokenIds: {
      queryKey: (_input?: unknown) => ['wallet.getIntentsOwnedTokenIds'],
    },
    getIntentsTokensMeta: {
      queryKey: (_input?: unknown) => ['wallet.getIntentsTokensMeta'],
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => walletMock,
  useAccount: () => accountMock,
}))

vi.mock('@/client/features/buckets/hooks/useFundingTokenBalance', () => ({
  useFundingTokenBalance: () => ({
    maxSpendAmount: '100',
    isLoading: false,
    isRefreshing: false,
    errorMessage: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/client/features/deposit/hooks/useDepositFormState', () => ({
  useDepositFormState: () => ({
    symbolOptions: [{ symbol: 'USDC' }],
    depositType: 'ORIGIN_CHAIN' as const,
    destinationAssetId: 'usdc.near',
    originAssetId: 'usdc.base',
    originChainOptions: [{ slug: 'near', label: 'Near' }],
    originChainSlug: 'near',
    originToken: {
      id: 'usdc.base',
      symbol: 'USDC',
      decimals: 6,
      blockchain: 'near',
      transferAssetId: 'nep141:usdc',
    },
    setOriginChainSlug: vi.fn(),
    setSymbol: vi.fn(),
    symbol: 'USDC',
  }),
}))

vi.mock('@/client/features/deposit/hooks/useDepositQuote', () => ({
  useDepositQuote: () => ({
    quoteMutation: {
      data: quoteDataMock,
      isPending: false,
      error: null,
      reset: quoteResetMock,
    },
    requestQuote: requestQuoteMock,
    requestQuoteAsync: requestQuoteAsyncMock,
  }),
}))

vi.mock('@/client/features/deposit/hooks/useDepositSend', () => ({
  useDepositSend: () => ({
    clearWalletError: vi.fn(),
    near: null,
    resetSendState: resetSendStateMock,
    sendDeposit: sendDepositMock,
    submitMutation: {
      isPending: false,
      error: null,
      reset: vi.fn(),
    },
    txHash: null,
    wallet: null,
    walletError: null,
    walletErrorMessage: null,
  }),
}))

vi.mock('@/client/features/deposit/hooks/useDepositStatus', () => ({
  useDepositStatus: () => ({
    refreshStatus: vi.fn(),
    resetStatus: resetStatusMock,
    status: depositStatusMock,
    statusQuery: { isFetching: false },
  }),
}))

function buildQuote(overrides?: Partial<DepositQuote>): DepositQuote {
  return {
    isLive: true,
    correlationId: 'corr-1',
    signature: 'sig-1',
    depositType: 'ORIGIN_CHAIN',
    originAssetId: 'usdc.base',
    destinationAssetId: 'usdc.near',
    intentsAccountId: 'alice.near',
    refundTo: 'alice.near',
    refundType: 'ORIGIN_CHAIN',
    depositAddress: '0xdeposit',
    depositMemo: undefined,
    deadline: '2026-01-01T00:30:00.000Z',
    minAmountIn: '1000000',
    minAmountInFormatted: '1.00',
    amountIn: '1000000',
    amountInFormatted: '1.00',
    amountOut: '1000000',
    amountOutFormatted: '1.00',
    minAmountOut: '1000000',
    timeEstimateSec: 15,
    ...overrides,
  }
}

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    ),
  }
}

describe('DepositWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    walletMock = {
      isReady: true,
      state: { chainType: 'near', address: 'alice.near', network: 'near' },
      statesByChain: {
        near: { address: 'alice.near', displayAddress: 'alice.near' },
      },
    }

    accountMock = {
      canMutate: true,
    }

    quoteDataMock = buildQuote({
      amountIn: '1000000',
      amountInFormatted: '1.00',
    })

    requestQuoteMock = vi.fn()
    requestQuoteAsyncMock = vi.fn().mockResolvedValue(
      buildQuote({
        amountIn: '50000000',
        amountInFormatted: '50.00',
      }),
    )
    quoteResetMock = vi.fn()
    sendDepositMock = vi.fn().mockResolvedValue(undefined)
    resetSendStateMock = vi.fn()
    resetStatusMock = vi.fn()
    depositStatusMock = null
  })

  afterEach(() => {
    cleanup()
  })

  it('re-quotes with the current amount before sending from wallet', async () => {
    const { DepositWidget } = await import('./DepositWidget')

    renderWithQueryClient(
      <DepositWidget
        isOpen={true}
        onClose={() => {}}
        prefill={{ amount: '50' }}
      />,
    )

    const sendButton = screen.getByRole('button', { name: 'SEND' })
    expect((sendButton as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(sendButton)

    await waitFor(() => {
      expect(sendDepositMock).toHaveBeenCalledTimes(1)
    })

    expect(requestQuoteAsyncMock).toHaveBeenCalledTimes(1)
    expect(sendDepositMock.mock.calls[0][0].amountIn).toBe('50000000')
  })

  it('shows wallet copy and hides quote panel before deposit detection', async () => {
    const { DepositWidget } = await import('./DepositWidget')

    renderWithQueryClient(
      <DepositWidget
        isOpen={true}
        onClose={() => {}}
        prefill={{ amount: '50' }}
      />,
    )

    expect(screen.getByRole('tab', { name: 'Wallet' })).toBeTruthy()
    expect(screen.queryByText('Send from wallet')).toBeNull()
    expect(screen.queryByRole('button', { name: /QUOTE DETAILS/ })).toBeNull()
  })

  it('keeps form visible while status is pending deposit', async () => {
    const { DepositWidget } = await import('./DepositWidget')

    depositStatusMock = { status: 'PENDING_DEPOSIT', updatedAt: 'now' }

    renderWithQueryClient(
      <DepositWidget
        isOpen={true}
        onClose={() => {}}
        prefill={{ amount: '50' }}
      />,
    )

    expect(screen.getByRole('button', { name: 'SEND' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /QUOTE DETAILS/ })).toBeNull()
  })

  it('shows only quote panel once deposit is detected', async () => {
    const { DepositWidget } = await import('./DepositWidget')

    depositStatusMock = { status: 'PROCESSING', updatedAt: 'now' }

    renderWithQueryClient(
      <DepositWidget
        isOpen={true}
        onClose={() => {}}
        prefill={{ amount: '50' }}
      />,
    )

    expect(screen.getByRole('button', { name: /QUOTE DETAILS/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'SEND' })).toBeNull()
  })

  it('invalidates intents balances and notifies parent on success', async () => {
    const { DepositWidget } = await import('./DepositWidget')

    depositStatusMock = { status: 'SUCCESS', updatedAt: 'now' }
    const onClose = vi.fn()
    const onDepositSuccess = vi.fn()
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    render(
      <QueryClientProvider client={queryClient}>
        <DepositWidget
          isOpen={true}
          onClose={onClose}
          onDepositSuccess={onDepositSuccess}
          prefill={{ amount: '1' }}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(onDepositSuccess).toHaveBeenCalledWith({
        intentsAccountId: 'alice.near',
      })
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledTimes(3)
    })
  })
})
