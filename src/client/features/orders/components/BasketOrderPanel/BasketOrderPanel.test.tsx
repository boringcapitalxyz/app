import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DepositToken } from '@/client/features/deposit'
import type { QuotePreview } from '@/shared/domain/types'

let walletMock: any
let intentsMock: any
let previewMutationFn: any

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => walletMock,
}))

vi.mock('@/client/features/portfolio', () => ({
  useIntentsBalances: (_args: unknown) => intentsMock,
}))

const previewMutationFnWrapper = (input: unknown) => previewMutationFn(input)
const previewMutationOptions = { mutationFn: previewMutationFnWrapper }
const trpcMock = {
  deposit: {
    tokens: {
      queryOptions: () => ({
        queryKey: ['deposit.tokens'],
        queryFn: () => Promise.resolve([]),
        enabled: false,
      }),
    },
  },
  orders: {
    preview: {
      mutationOptions: () => previewMutationOptions,
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

function buildToken(overrides: Partial<DepositToken>): DepositToken {
  return {
    id: 'token-1',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'near',
    ...overrides,
  }
}

function buildPreview(overrides?: Partial<QuotePreview>): QuotePreview {
  return {
    basketId: 'basket-1',
    fundingTokenId: 'usdc.near',
    kind: 'INVEST',
    spendAmount: '1',
    slippageBps: 50,
    legs: [{ assetId: 'near', weightBps: 10_000, spendAmount: '1' }],
    disclaimer: 'Test disclaimer',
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
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  )
}

describe('BasketOrderPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    window.localStorage.clear()
    window.scrollTo = vi.fn()

    previewMutationFn = vi.fn()

    walletMock = {
      state: { chainType: undefined, address: undefined },
      statesByChain: {},
    }

    intentsMock = {
      tokens: [],
      balancesByTokenId: {},
      intentsAccountId: null,
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('shows a SIGN IN overlay when no signer wallets are connected', async () => {
    const { BasketOrderPanel } = await import('./BasketOrderPanel')

    renderWithQueryClient(
      <BasketOrderPanel
        basketId="basket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    screen.getByText('Connect an EVM, Solana, NEAR, or Passkey wallet')
    screen.getByRole('button', { name: 'SIGN IN' })
  })

  it('prompts to deposit the exact shortfall when Intents balance is insufficient', async () => {
    const { BasketOrderPanel } = await import('./BasketOrderPanel')

    walletMock = {
      state: { chainType: 'near', address: 'alice.near' },
      statesByChain: {
        near: { address: 'alice.near', displayAddress: 'alice.near' },
      },
    }

    const nearUsdc = buildToken({
      id: 'usdc.near',
      blockchain: 'near',
      icon: '/static/icons/token/usdc.svg',
    })

    intentsMock = {
      tokens: [nearUsdc],
      balancesByTokenId: { 'usdc.near': String(1_000_000n) },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }

    const onOpenDeposit = vi.fn()

    renderWithQueryClient(
      <BasketOrderPanel
        basketId="basket-1"
        defaultSpendAmount="2"
        defaultSlippageBps={50}
        onOpenDeposit={onOpenDeposit}
        onOpenConfirm={() => {}}
      />,
    )

    const depositButtons = await screen.findAllByRole('button', {
      name: /deposit 1 usdc/i,
    })
    expect(depositButtons).toHaveLength(2)

    const maxButton = screen.getByRole('button', { name: 'MAX' })
    const controlsRow = maxButton.parentElement
    expect(controlsRow?.contains(depositButtons[0])).toBe(true)
    expect(screen.queryByRole('button', { name: 'Deposit' })).toBeNull()

    fireEvent.click(depositButtons[0])

    expect(onOpenDeposit).toHaveBeenCalledTimes(1)
    expect(onOpenDeposit).toHaveBeenCalledWith({
      originAssetId: 'usdc.near',
      amount: '1',
    })
  })

  it('previews and opens confirm when ready', async () => {
    const { BasketOrderPanel } = await import('./BasketOrderPanel')

    walletMock = {
      state: { chainType: 'near', address: 'alice.near' },
      statesByChain: {
        near: { address: 'alice.near', displayAddress: 'alice.near' },
      },
    }

    const nearUsdc = buildToken({
      id: 'usdc.near',
      blockchain: 'near',
      icon: '/static/icons/token/usdc.svg',
    })

    intentsMock = {
      tokens: [nearUsdc],
      balancesByTokenId: { 'usdc.near': String(2_000_000n) },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }

    const preview = buildPreview()
    previewMutationFn = vi.fn().mockResolvedValue(preview)

    const onOpenConfirm = vi.fn()

    renderWithQueryClient(
      <BasketOrderPanel
        basketId="basket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={onOpenConfirm}
      />,
    )

    const button = screen.getByRole('button', { name: 'Review quote' })
    await waitFor(() => {
      expect((button as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(button)

    await waitFor(() => {
      expect(previewMutationFn).toHaveBeenCalledTimes(1)
    })

    await waitFor(() => {
      expect(onOpenConfirm).toHaveBeenCalledTimes(1)
    })

    const args = onOpenConfirm.mock.calls[0]?.[0]
    expect(args.preview).toEqual(preview)
    expect(args.fundingToken.id).toBe('usdc.near')
    expect(args.inputs.basketId).toBe('basket-1')
    expect(args.inputs.spendAmount).toBe('1')
    expect(args.inputs.slippageBps).toBe(50)
    expect(args.inputs.signerChainType).toBe('near')
    expect(args.inputs.signerAddress).toBe('alice.near')
    expect(args.inputs.funding.mode).toBe('MULTI')
    expect(args.inputs.funding.allocations).toEqual([
      { fundingTokenId: 'usdc.near', amountBase: '1000000' },
    ])
  })
})
