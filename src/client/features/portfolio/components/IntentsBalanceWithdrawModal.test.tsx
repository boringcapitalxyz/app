import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { IntentsBalanceWithdrawModal } from './IntentsBalanceWithdrawModal'

import type { ReactNode } from 'react'
import type * as ReactQuery from '@tanstack/react-query'
import type { DepositToken } from '@/client/features/deposit'
import type { WithdrawPreview } from '@/client/features/withdraw/types'

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn((_options: unknown) => ({ data: { tokens: [] } })),
}))

let walletMock: any
let accountMock: any
let requestPreviewMock: any
let previewMutationMock: any
let submitWithdrawMock: any
let submitResetMock: any

vi.mock('@headlessui/react', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogBackdrop: ({ children, ...rest }: any) => (
    <div {...rest}>{children}</div>
  ),
  DialogPanel: ({ children, ...rest }: any) => <div {...rest}>{children}</div>,
  DialogTitle: ({ children, ...rest }: any) => <h2 {...rest}>{children}</h2>,
}))

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof ReactQuery>(
    '@tanstack/react-query',
  )

  return {
    ...actual,
    useQuery: (options: unknown) => useQueryMock(options),
  }
})

vi.mock('@/client/integrations/wallet', () => ({
  useWallet: () => walletMock,
  useAccount: () => accountMock,
}))

const trpcMock = {
  withdraw: {
    routeTokens: {
      queryOptions: ({ originAssetId }: { originAssetId: string }) => ({
        queryKey: ['withdraw.routeTokens', originAssetId],
        queryFn: () => Promise.resolve({ tokens: [] }),
      }),
    },
  },
}

vi.mock('@/client/integrations/trpc/react', () => ({
  useTRPC: () => trpcMock,
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawPreview', () => ({
  useWithdrawPreview: () => ({
    previewMutation: previewMutationMock,
    requestPreview: requestPreviewMock,
  }),
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawSubmit', () => ({
  useWithdrawSubmit: () => ({
    isPending: false,
    submitWithdraw: submitWithdrawMock,
    reset: submitResetMock,
  }),
}))

vi.mock('@/client/features/withdraw/hooks/useWithdrawStatus', () => ({
  useWithdrawStatus: () => ({
    statusText: null,
    status: null,
    statusQuery: { isLoading: false },
    isTerminal: false,
    refreshStatus: vi.fn(),
  }),
}))

vi.mock('@/client/ui/components/ChainSlugRadioGroup', () => ({
  ChainSlugRadioGroup: ({
    value,
    onChange,
    ariaLabel,
    testId,
    options,
  }: any) => (
    <select
      aria-label={ariaLabel}
      data-testid={testId}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option: any) => (
        <option key={option.slug} value={option.slug}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))

function buildPreview(overrides?: Partial<WithdrawPreview>): WithdrawPreview {
  return {
    correlationId: 'corr-1',
    signature: 'signature',
    deadline: '2026-03-01T00:00:00.000Z',
    depositAddress: 'intents.near',
    amountIn: '1000000',
    amountInFormatted: '1.000000',
    amountOut: '1000000',
    amountOutFormatted: '1.000000',
    minAmountOut: '0.990000',
    timeEstimateSec: 15,
    originAssetId: 'usdc.near',
    destinationAssetId: 'usdc.near',
    quoteRequest: {},
    ...overrides,
  }
}

function buildToken(overrides?: Partial<DepositToken>): DepositToken {
  return {
    id: 'usdc.near',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'near',
    ...overrides,
  }
}

function renderWithdrawModal() {
  const originToken = buildToken()
  return render(
    <IntentsBalanceWithdrawModal
      isOpen={true}
      originToken={originToken}
      originBalanceBase={1000000n}
      intentsAccountId="alice.near"
      availableTokens={[originToken]}
      onClose={() => {}}
    />,
  )
}

function setValidWithdrawInputs() {
  fireEvent.change(screen.getByLabelText('Amount'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByTestId('withdraw-destination-network'), {
    target: { value: 'near' },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('IntentsBalanceWithdrawModal', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useQueryMock.mockReturnValue({ data: { tokens: [] } })
    walletMock = {
      state: {
        address: '0xabc',
        chainType: 'evm',
      },
    }
    accountMock = { canMutate: true }
    requestPreviewMock = vi.fn().mockResolvedValue(buildPreview())
    previewMutationMock = {
      data: null,
      isPending: false,
      reset: vi.fn(),
    }
    submitWithdrawMock = vi.fn()
    submitResetMock = vi.fn()
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('runs close cleanup once per open->closed transition', () => {
    const originToken = buildToken()
    const onClose = vi.fn()
    const { rerender } = render(
      <IntentsBalanceWithdrawModal
        isOpen={true}
        originToken={originToken}
        originBalanceBase={1_000_000n}
        intentsAccountId="alice.near"
        availableTokens={[originToken]}
        onClose={onClose}
      />,
    )

    const previewResetBaseline = previewMutationMock.reset.mock.calls.length
    const submitResetBaseline = submitResetMock.mock.calls.length

    rerender(
      <IntentsBalanceWithdrawModal
        isOpen={false}
        originToken={originToken}
        originBalanceBase={1_000_000n}
        intentsAccountId="alice.near"
        availableTokens={[originToken]}
        onClose={onClose}
      />,
    )

    expect(previewMutationMock.reset).toHaveBeenCalledTimes(
      previewResetBaseline + 1,
    )
    expect(submitResetMock).toHaveBeenCalledTimes(submitResetBaseline + 1)

    rerender(
      <IntentsBalanceWithdrawModal
        isOpen={false}
        originToken={originToken}
        originBalanceBase={1_000_000n}
        intentsAccountId="alice.near"
        availableTokens={[originToken]}
        onClose={onClose}
      />,
    )

    expect(previewMutationMock.reset).toHaveBeenCalledTimes(
      previewResetBaseline + 1,
    )
    expect(submitResetMock).toHaveBeenCalledTimes(submitResetBaseline + 1)
  })

  it('debounces auto-preview while recipient input changes rapidly', async () => {
    renderWithdrawModal()
    setValidWithdrawInputs()

    const recipientInput = screen.getByLabelText('Recipient')
    fireEvent.change(recipientInput, { target: { value: '0x1' } })
    fireEvent.change(recipientInput, { target: { value: '0x12' } })
    fireEvent.change(recipientInput, { target: { value: '0x123' } })

    expect(requestPreviewMock).toHaveBeenCalledTimes(0)
    await act(() => {
      vi.advanceTimersByTime(399)
    })
    expect(requestPreviewMock).toHaveBeenCalledTimes(0)

    await act(async () => {
      vi.advanceTimersByTime(1)
      await Promise.resolve()
    })

    expect(requestPreviewMock).toHaveBeenCalledTimes(1)
    expect(requestPreviewMock).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: '0x123',
      }),
    )
  })

  it('ignores stale preview responses and keeps the newest quote visible', async () => {
    const queued: Array<{
      request: ReturnType<typeof deferred<WithdrawPreview>>
      recipient: string
    }> = []
    requestPreviewMock = vi.fn((input: { recipient: string }) => {
      const request = deferred<WithdrawPreview>()
      queued.push({ request, recipient: input.recipient })
      return request.promise
    })

    renderWithdrawModal()
    setValidWithdrawInputs()

    const recipientInput = screen.getByLabelText('Recipient')

    fireEvent.change(recipientInput, { target: { value: '0xold' } })
    await act(() => {
      vi.advanceTimersByTime(400)
    })

    fireEvent.change(recipientInput, { target: { value: '0xnew' } })
    await act(() => {
      vi.advanceTimersByTime(400)
    })

    expect(requestPreviewMock).toHaveBeenCalledTimes(2)
    expect(queued[0]?.recipient).toBe('0xold')
    expect(queued[1]?.recipient).toBe('0xnew')

    await act(async () => {
      queued[1]?.request.resolve(
        buildPreview({
          amountOutFormatted: '2.222222',
          minAmountOut: '2.111111',
        }),
      )
      await Promise.resolve()
    })

    screen.getByText('2.222222')

    await act(async () => {
      queued[0]?.request.resolve(
        buildPreview({
          amountOutFormatted: '1.111111',
          minAmountOut: '1.000000',
        }),
      )
      await Promise.resolve()
    })

    screen.getByText('2.222222')
    expect(screen.queryByText('1.111111')).toBeNull()
  })

  it('runs manual refresh immediately without waiting for debounce delay', () => {
    renderWithdrawModal()
    setValidWithdrawInputs()

    fireEvent.change(screen.getByLabelText('Recipient'), {
      target: { value: '0ximmediate' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Refresh quote' }))
    expect(requestPreviewMock).toHaveBeenCalledTimes(1)
    expect(requestPreviewMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ recipient: '0ximmediate' }),
    )
  })

  it('renders a dry preview without executable deposit fields', async () => {
    requestPreviewMock = vi.fn().mockResolvedValue(
      buildPreview({
        depositAddress: undefined,
        depositMemo: undefined,
        amountOutFormatted: '0.950000',
      }),
    )

    renderWithdrawModal()
    setValidWithdrawInputs()
    fireEvent.change(screen.getByLabelText('Recipient'), {
      target: { value: '0xdrypreview' },
    })

    await act(async () => {
      vi.advanceTimersByTime(400)
      await Promise.resolve()
    })

    screen.getByText('Withdraw Quote')
    screen.getByText('0.950000')
  })

  it('formats minimum receive using destination token decimals', async () => {
    requestPreviewMock = vi.fn().mockResolvedValue(
      buildPreview({
        minAmountOut: '990000',
        amountOutFormatted: '1.250000',
      }),
    )

    renderWithdrawModal()
    setValidWithdrawInputs()
    fireEvent.change(screen.getByLabelText('Recipient'), {
      target: { value: '0xminout' },
    })

    await act(async () => {
      vi.advanceTimersByTime(400)
      await Promise.resolve()
    })

    screen.getByText('0.99')
  })

  it('starts status polling after prepare instead of closing immediately', async () => {
    const onClose = vi.fn()
    const onSuccess = vi.fn().mockResolvedValue(undefined)
    requestPreviewMock = vi.fn().mockResolvedValue(buildPreview())

    submitWithdrawMock.mockResolvedValue({
      preview: buildPreview(),
      signingRequests: [],
      quoteHashes: [],
      statusKey: {
        depositAddress: 'deposit.near',
        depositMemo: 'memo-1',
      },
    })

    render(
      <IntentsBalanceWithdrawModal
        isOpen={true}
        originToken={buildToken()}
        originBalanceBase={1_000_000n}
        intentsAccountId="alice.near"
        availableTokens={[buildToken()]}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    )

    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByTestId('withdraw-destination-network'), {
      target: { value: 'near' },
    })
    fireEvent.change(screen.getByLabelText('Recipient'), {
      target: { value: 'alice.near' },
    })

    await act(async () => {
      vi.advanceTimersByTime(400)
      await Promise.resolve()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))

    await act(async () => {
      await Promise.resolve()
    })

    expect(submitWithdrawMock).toHaveBeenCalledWith(
      expect.objectContaining({
        destinationChain: 'near',
      }),
    )
    screen.getByText('Withdraw Status')
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})
