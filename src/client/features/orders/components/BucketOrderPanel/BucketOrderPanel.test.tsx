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

const { conversionModalRenderMock, conversionModalConvertMock } = vi.hoisted(
  () => ({
    conversionModalRenderMock: vi.fn(),
    conversionModalConvertMock: vi.fn(),
  }),
)

let walletMock: any
let intentsMock: any
let previewMutationFn: any
let fundingTokenBalanceMock: any
let walletFundingRefetchMock: any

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

vi.mock('@/client/features/portfolio', () => ({
  useIntentsBalances: (_args: unknown) => intentsMock,
}))

vi.mock('@/client/features/buckets/hooks/useFundingTokenBalance', () => ({
  useFundingTokenBalance: (args: unknown) => fundingTokenBalanceMock(args),
}))

vi.mock('./BucketOrderConversionModal', () => ({
  BucketOrderConversionModal: (props: any) => {
    conversionModalRenderMock(props)
    return props.isOpen ? (
      <div data-testid="bucket-order-conversion-modal">
        <button
          type="button"
          onClick={() => {
            conversionModalConvertMock()
            void props.onConverted()
          }}
        >
          Complete conversion
        </button>
      </div>
    ) : null
  },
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
    bucketId: 'bucket-1',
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
  const rendered = render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  )
  return {
    ...rendered,
    queryClient,
    rerender: (nextUi: React.ReactElement) =>
      rendered.rerender(
        <QueryClientProvider client={queryClient}>
          {nextUi}
        </QueryClientProvider>,
      ),
  }
}

describe('BucketOrderPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    conversionModalRenderMock.mockReset()
    conversionModalConvertMock.mockReset()

    window.localStorage.clear()
    window.scrollTo = vi.fn()

    previewMutationFn = vi.fn()
    walletFundingRefetchMock = vi.fn().mockResolvedValue(undefined)
    fundingTokenBalanceMock = vi.fn().mockReturnValue({
      maxSpendAmount: null,
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    walletMock = {
      state: { chainType: undefined, address: undefined },
      statesByChain: {},
    }

    intentsMock = {
      tokens: [],
      balancesByTokenId: {},
      intentsAccountId: null,
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: vi.fn(),
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('shows a SIGN IN overlay when no signer wallets are connected', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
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
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="2"
        defaultSlippageBps={50}
        onOpenDeposit={onOpenDeposit}
        onOpenConfirm={() => {}}
      />,
    )

    const equation = await screen.findByTestId('bucket-balance-equation')
    const equationText = equation.textContent
    expect(equationText).toMatch(/Intents:\s*1/)
    expect(equationText).toMatch(/Wallet:\s*0/)
    expect(equationText).toMatch(/Total:\s*1/)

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

  it('uses Intents + selected wallet balance for 25%/50%/MAX presets', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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

    fundingTokenBalanceMock.mockReturnValue({
      maxSpendAmount: '3',
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="0.5"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const equation = await screen.findByTestId('bucket-balance-equation')
    const equationText = equation.textContent
    expect(equationText).toMatch(/Intents:\s*1/)
    expect(equationText).toMatch(/Wallet:\s*3/)
    expect(equationText).toMatch(/Total:\s*4/)

    const spendAmountInput =
      screen.getByLabelText<HTMLInputElement>('Spend amount')

    const btn25 = screen.getByRole('button', { name: '25%' })
    const btn50 = screen.getByRole('button', { name: '50%' })
    const btnMax = screen.getByRole('button', { name: 'MAX' })
    const btnMaxWithWallet = screen.getByRole('button', {
      name: 'MAX + Wallet',
    })

    expect(btn25.getAttribute('title') ?? '').toContain(
      '25% of Intents balance',
    )
    expect(btn50.getAttribute('title') ?? '').toContain(
      '50% of Intents balance',
    )
    expect(btnMax.getAttribute('title') ?? '').toContain('full Intents balance')

    await waitFor(() => {
      expect((btn25 as HTMLButtonElement).disabled).toBe(false)
      expect((btn50 as HTMLButtonElement).disabled).toBe(false)
      expect((btnMax as HTMLButtonElement).disabled).toBe(false)
      expect((btnMaxWithWallet as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(btn25)
    expect(spendAmountInput.value).toBe('0.25')

    fireEvent.click(btn50)
    expect(spendAmountInput.value).toBe('0.5')

    fireEvent.click(btnMax)
    expect(spendAmountInput.value).toBe('1')

    fireEvent.click(btnMaxWithWallet)
    expect(spendAmountInput.value).toBe('4')
  })

  it('shows loading placeholders in inline balance equation while Intents loads', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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
      isLoading: true,
      errorMessage: null,
      refetch: vi.fn(),
    }

    fundingTokenBalanceMock.mockReturnValue({
      maxSpendAmount: '3',
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="0.5"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const equation = await screen.findByTestId('bucket-balance-equation')
    const equationText = equation.textContent
    expect(equationText).toMatch(/Intents:\s*\.\.\./)
    expect(equationText).toMatch(/Wallet:\s*3/)
    expect(equationText).toMatch(/Total:\s*\.\.\./)
  })

  it('shows Intents unavailable in inline balance equation when fetch errors', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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
      errorMessage: 'Failed to fetch',
      refetch: vi.fn(),
    }

    fundingTokenBalanceMock.mockReturnValue({
      maxSpendAmount: '3',
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="0.5"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const equation = await screen.findByTestId('bucket-balance-equation')
    const equationText = equation.textContent
    expect(equationText).toMatch(/Intents:\s*UNAVAILABLE/)
    expect(equationText).toMatch(/Wallet:\s*3/)
    expect(equationText).toMatch(/Total:\s*UNAVAILABLE/)
  })

  it('shows deposit CTA when wallet covers total but Intents is short', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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

    fundingTokenBalanceMock.mockReturnValue({
      maxSpendAmount: '3',
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="2"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const depositButtons = await screen.findAllByRole('button', {
      name: /deposit 1 usdc/i,
    })
    expect(depositButtons).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'MAX + Wallet' })).toBeNull()
  })

  it('shows deposit shortfall CTA when Intents + wallet are insufficient', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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

    fundingTokenBalanceMock.mockReturnValue({
      maxSpendAmount: '0.5',
      isLoading: false,
      isRefreshing: false,
      errorMessage: null,
      refetch: walletFundingRefetchMock,
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="3"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const depositButtons = await screen.findAllByRole('button', {
      name: /deposit 2 usdc/i,
    })
    expect(depositButtons).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'MAX + Wallet' })).toBeNull()
  })

  it.each([
    {
      signerChainType: 'near',
      address: 'alice.near',
      expectedTokenId: 'usdc.near',
      statesByChain: {
        near: { address: 'alice.near', displayAddress: 'alice.near' },
      },
    },
    {
      signerChainType: 'evm',
      address: '0x000000000000000000000000000000000000dEaD',
      expectedTokenId: 'usdc.eth',
      statesByChain: {
        evm: {
          address: '0x000000000000000000000000000000000000dEaD',
          displayAddress: '0x0000...dEaD',
        },
      },
    },
    {
      signerChainType: 'solana',
      address: 'So11111111111111111111111111111111111111112',
      expectedTokenId: 'usdc.sol',
      statesByChain: {
        solana: {
          address: 'So11111111111111111111111111111111111111112',
          displayAddress: 'So111...11112',
        },
      },
    },
  ])(
    'selects signer-chain token for wallet preset balance ($signerChainType)',
    async ({ signerChainType, address, expectedTokenId, statesByChain }) => {
      const { BucketOrderPanel } = await import('./BucketOrderPanel')

      walletMock = {
        state: { chainType: signerChainType, address },
        statesByChain,
      }

      const nearUsdc = buildToken({
        id: 'usdc.near',
        blockchain: 'near',
      })
      const evmUsdc = buildToken({
        id: 'usdc.eth',
        blockchain: 'eth',
      })
      const solUsdc = buildToken({
        id: 'usdc.sol',
        blockchain: 'sol',
      })

      intentsMock = {
        tokens: [nearUsdc, evmUsdc, solUsdc],
        balancesByTokenId: {
          'usdc.near': String(2_000_000n),
          'usdc.eth': String(2_000_000n),
          'usdc.sol': String(2_000_000n),
        },
        intentsAccountId: 'intents.alice',
        isLoading: false,
        errorMessage: null,
        refetch: vi.fn(),
      }

      renderWithQueryClient(
        <BucketOrderPanel
          bucketId="bucket-1"
          defaultSpendAmount="1"
          defaultSlippageBps={50}
          onOpenDeposit={() => {}}
          onOpenConfirm={() => {}}
        />,
      )

      await waitFor(() => {
        expect(
          fundingTokenBalanceMock.mock.calls.some(
            ([args]: Array<any>) => args?.token?.id === expectedTokenId,
          ),
        ).toBe(true)
      })
    },
  )

  it('forces intents and wallet refresh after post-deposit nonce updates', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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

    let resolveIntentsRefetch!: () => void
    const intentsRefetchPromise = new Promise<void>((resolve) => {
      resolveIntentsRefetch = resolve
    })
    const intentsRefetch = vi.fn(() => intentsRefetchPromise)

    intentsMock = {
      tokens: [nearUsdc],
      balancesByTokenId: { 'usdc.near': String(2_000_000n) },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: intentsRefetch,
    }

    const { rerender } = renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        postDepositRefreshNonce={0}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    rerender(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        postDepositRefreshNonce={1}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    await waitFor(() => {
      expect(intentsRefetch).toHaveBeenCalledTimes(1)
      expect(walletFundingRefetchMock).toHaveBeenCalledTimes(1)
    })

    await screen.findByText('Refreshing balances...')
    const investButton = screen.getByRole('button', {
      name: 'INVEST',
    })
    if (!(investButton instanceof HTMLButtonElement)) {
      throw new Error('Expected INVEST to resolve to an HTMLButtonElement')
    }
    expect(investButton.disabled).toBe(true)

    resolveIntentsRefetch()

    await waitFor(() => {
      expect(screen.queryByText('Refreshing balances...')).toBeNull()
    })
  })

  it('previews and opens confirm when ready', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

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
    previewMutationFn = vi.fn().mockResolvedValue({
      kind: 'INVEST',
      quotePreview: preview,
    })

    const onOpenConfirm = vi.fn()

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={onOpenConfirm}
      />,
    )

    const button = screen.getByRole('button', { name: 'INVEST' })
    await waitFor(() => {
      expect((button as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(button)

    await waitFor(() => {
      expect(previewMutationFn).toHaveBeenCalledTimes(1)
    })
    expect(previewMutationFn).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'INVEST',
      }),
    )

    await waitFor(() => {
      expect(onOpenConfirm).toHaveBeenCalledTimes(1)
    })

    const args = onOpenConfirm.mock.calls[0]?.[0]
    expect(args.preview).toEqual(preview)
    expect(args.fundingToken.id).toBe('usdc.near')
    expect(args.inputs.bucketId).toBe('bucket-1')
    expect(args.inputs.spendAmount).toBe('1')
    expect(args.inputs.slippageBps).toBe(50)
    expect(args.inputs.signerChainType).toBe('near')
    expect(args.inputs.signerAddress).toBe('alice.near')
    expect(args.inputs.funding.mode).toBe('MULTI')
    expect(args.inputs.funding.allocations).toEqual([
      { fundingTokenId: 'usdc.near', amountBase: '1000000' },
    ])
  })

  it('offers and applies NEAR fallback routing after no-liquidity preview failure', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

    walletMock = {
      state: {
        chainType: 'solana',
        address: 'So11111111111111111111111111111111111111112',
      },
      statesByChain: {
        solana: {
          address: 'So11111111111111111111111111111111111111112',
          displayAddress: 'So111...11112',
        },
      },
    }

    const solUsdc = buildToken({
      id: 'usdc.sol',
      symbol: 'USDC',
      blockchain: 'sol',
    })
    const nearUsdc = buildToken({
      id: 'usdc.near',
      symbol: 'USDC',
      blockchain: 'near',
    })
    const nearUsdt = buildToken({
      id: 'usdt.near',
      symbol: 'USDT',
      blockchain: 'near',
    })

    intentsMock = {
      tokens: [solUsdc, nearUsdc, nearUsdt],
      balancesByTokenId: {
        'usdc.sol': String(2_000_000n),
        'usdc.near': String(3_000_000n),
        'usdt.near': String(0n),
      },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }

    previewMutationFn = vi.fn((input: any) => {
      if (input?.funding?.mode === 'MULTI') {
        throw new Error(
          'No liquidity is currently available for: WBNB. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
        )
      }

      if (
        input?.funding?.mode === 'SINGLE' &&
        input.funding.fundingTokenId === 'usdc.near'
      ) {
        return {
          kind: 'INVEST',
          quotePreview: buildPreview({
            fundingTokenId: 'usdc.near',
            spendAmount: '1',
          }),
        }
      }

      throw new Error('No fallback route')
    })

    const onOpenConfirm = vi.fn()

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={onOpenConfirm}
      />,
    )

    const investButton = screen.getByRole('button', { name: 'INVEST' })
    await waitFor(() => {
      expect((investButton as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(investButton)

    const fallbackButton = await screen.findByRole('button', {
      name: 'Use USDC (NEAR)',
    })

    fireEvent.click(fallbackButton)

    await waitFor(() => {
      expect(onOpenConfirm).toHaveBeenCalledTimes(1)
    })
    expect(onOpenConfirm.mock.calls[0]?.[0]?.inputs?.funding).toEqual({
      mode: 'SINGLE',
      fundingTokenId: 'usdc.near',
    })
  })

  it('probes same-symbol NEAR fallback before alternate symbols', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

    walletMock = {
      state: {
        chainType: 'solana',
        address: 'So11111111111111111111111111111111111111112',
      },
      statesByChain: {
        solana: {
          address: 'So11111111111111111111111111111111111111112',
          displayAddress: 'So111...11112',
        },
      },
    }

    const solUsdt = buildToken({
      id: 'usdt.sol',
      symbol: 'USDT',
      blockchain: 'sol',
    })
    const nearUsdt = buildToken({
      id: 'usdt.near',
      symbol: 'USDT',
      blockchain: 'near',
    })
    const nearUsdc = buildToken({
      id: 'usdc.near',
      symbol: 'USDC',
      blockchain: 'near',
    })

    intentsMock = {
      tokens: [solUsdt, nearUsdt, nearUsdc],
      balancesByTokenId: {
        'usdt.sol': String(2_000_000n),
        'usdt.near': String(2_000_000n),
        'usdc.near': String(2_000_000n),
      },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }

    previewMutationFn = vi.fn((input: any) => {
      if (input?.funding?.mode === 'MULTI') {
        throw new Error(
          'No liquidity is currently available for: WBNB. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
        )
      }

      if (
        input?.funding?.mode === 'SINGLE' &&
        input.funding.fundingTokenId === 'usdt.near'
      ) {
        return {
          kind: 'INVEST',
          quotePreview: buildPreview({
            fundingTokenId: 'usdt.near',
            spendAmount: '1',
          }),
        }
      }

      if (
        input?.funding?.mode === 'SINGLE' &&
        input.funding.fundingTokenId === 'usdc.near'
      ) {
        return {
          kind: 'INVEST',
          quotePreview: buildPreview({
            fundingTokenId: 'usdc.near',
            spendAmount: '1',
          }),
        }
      }

      throw new Error('No fallback route')
    })

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultFundingTokenId="usdt.sol"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={() => {}}
      />,
    )

    const investButton = screen.getByRole('button', { name: 'INVEST' })
    await waitFor(() => {
      expect((investButton as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(investButton)

    await screen.findByRole('button', {
      name: 'Use USDT (NEAR)',
    })

    await waitFor(() => {
      const singleProbeIds = previewMutationFn.mock.calls
        .map(([input]: Array<any>) => input?.funding)
        .filter((funding: any) => funding?.mode === 'SINGLE')
        .map((funding: any) => funding?.fundingTokenId)
      expect(singleProbeIds.slice(0, 2)).toEqual(['usdt.near', 'usdc.near'])
    })
  })

  it('auto-opens conversion modal when fallback route is quoted but underfunded', async () => {
    const { BucketOrderPanel } = await import('./BucketOrderPanel')

    walletMock = {
      state: {
        chainType: 'solana',
        address: 'So11111111111111111111111111111111111111112',
      },
      statesByChain: {
        solana: {
          address: 'So11111111111111111111111111111111111111112',
          displayAddress: 'So111...11112',
        },
      },
    }

    const solUsdc = buildToken({
      id: 'usdc.sol',
      symbol: 'USDC',
      blockchain: 'sol',
    })
    const nearUsdc = buildToken({
      id: 'usdc.near',
      symbol: 'USDC',
      blockchain: 'near',
    })

    intentsMock = {
      tokens: [solUsdc, nearUsdc],
      balancesByTokenId: {
        'usdc.sol': String(2_000_000n),
        'usdc.near': String(250_000n),
      },
      intentsAccountId: 'intents.alice',
      isLoading: false,
      errorMessage: null,
      refetch: vi.fn(),
    }

    previewMutationFn = vi.fn((input: any) => {
      if (input?.funding?.mode === 'MULTI') {
        throw new Error(
          'No liquidity is currently available for: WBNB. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
        )
      }

      if (
        input?.funding?.mode === 'SINGLE' &&
        input.funding.fundingTokenId === 'usdc.near'
      ) {
        return {
          kind: 'INVEST',
          quotePreview: buildPreview({
            fundingTokenId: 'usdc.near',
            spendAmount: '1',
          }),
        }
      }

      throw new Error('No fallback route')
    })

    const onOpenConfirm = vi.fn()

    renderWithQueryClient(
      <BucketOrderPanel
        bucketId="bucket-1"
        defaultSpendAmount="1"
        defaultSlippageBps={50}
        onOpenDeposit={() => {}}
        onOpenConfirm={onOpenConfirm}
      />,
    )

    const investButton = screen.getByRole('button', { name: 'INVEST' })
    await waitFor(() => {
      expect((investButton as HTMLButtonElement).disabled).toBe(false)
    })

    fireEvent.click(investButton)

    const fallbackButton = await screen.findByRole('button', {
      name: 'Use USDC (NEAR)',
    })
    expect((fallbackButton as HTMLButtonElement).disabled).toBe(true)
    screen.getByText(/manually, then retry\./i, { selector: 'span' })

    await screen.findByTestId('bucket-order-conversion-modal')

    await waitFor(() => {
      expect(conversionModalRenderMock).toHaveBeenCalled()
    })

    const modalProps =
      conversionModalRenderMock.mock.calls[
        conversionModalRenderMock.mock.calls.length - 1
      ]?.[0]
    expect(modalProps?.sourceToken?.id).toBe('usdc.sol')
    expect(modalProps?.destinationToken?.id).toBe('usdc.near')
    expect(modalProps?.amount).toBe('0.75')

    fireEvent.click(screen.getByRole('button', { name: 'Complete conversion' }))

    await waitFor(() => {
      expect(onOpenConfirm).toHaveBeenCalledTimes(1)
    })
    expect(onOpenConfirm.mock.calls[0]?.[0]?.inputs?.funding).toEqual({
      mode: 'SINGLE',
      fundingTokenId: 'usdc.near',
    })
  })
})
