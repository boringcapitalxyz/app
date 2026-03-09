import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const nearWalletMock = {
  accountId: 'alice.near' as string | undefined,
  connect: vi.fn(),
  signOut: vi.fn(),
  signMessage: vi.fn(),
  signAndSendTransaction: vi.fn(),
  signAndSendTransactions: vi.fn(),
}

vi.mock('@/client/integrations/near/wallet', () => ({
  useNearWallet: () => nearWalletMock,
}))

function rpcCallFunctionResponse(value: unknown): Response {
  const encoded = Array.from(new TextEncoder().encode(JSON.stringify(value)))
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 'test',
      result: { result: encoded },
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  )
}

describe('useNearChain.sendNep141Transfer', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    nearWalletMock.accountId = 'alice.near'
    nearWalletMock.signAndSendTransaction.mockReset()
  })

  it('sends ft_transfer directly when receiver is already registered', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(rpcCallFunctionResponse({ total: '1' }))

    nearWalletMock.signAndSendTransaction.mockResolvedValueOnce({
      transaction: { hash: 'tx-transfer' },
    })

    const { useNearChain } = await import('./useNearChain')
    const { result } = renderHook(() => useNearChain())

    const res = await result.current.sendNep141Transfer({
      assetId: '1cs_v1:near:nep141:usdt.tether-token.near',
      to: 'deposit.near',
      amount: '1000000',
      memo: 'memo',
    })

    expect(res).toEqual({ hash: 'tx-transfer' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(nearWalletMock.signAndSendTransaction).toHaveBeenCalledTimes(1)
    const tx = nearWalletMock.signAndSendTransaction.mock.calls[0]?.[0]
    expect(tx?.receiverId).toBe('usdt.tether-token.near')
    expect(tx?.actions?.[0]?.params?.methodName).toBe('ft_transfer')
  })

  it('registers receiver storage before transfer when receiver is unregistered', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(rpcCallFunctionResponse(null))
      .mockResolvedValueOnce(
        rpcCallFunctionResponse({ min: '1250000000000000000000' }),
      )

    nearWalletMock.signAndSendTransaction.mockResolvedValueOnce({
      transaction: { hash: 'tx-combined' },
    })

    const { useNearChain } = await import('./useNearChain')
    const { result } = renderHook(() => useNearChain())

    const res = await result.current.sendNep141Transfer({
      assetId: '1cs_v1:near:nep141:usdt.tether-token.near',
      to: 'd33a5cab045d22c34157d22744aeabce203d260767fa096224d327e502b81aa7',
      amount: '1000000',
    })

    expect(res).toEqual({ hash: 'tx-combined' })
    expect(nearWalletMock.signAndSendTransaction).toHaveBeenCalledTimes(1)
    const tx = nearWalletMock.signAndSendTransaction.mock.calls[0]?.[0]

    expect(tx?.actions?.[0]?.params?.methodName).toBe('storage_deposit')
    expect(tx?.actions?.[0]?.params?.deposit).toBe('1250000000000000000000')
    expect(tx?.actions?.[1]?.params?.methodName).toBe('ft_transfer')
  })

  it('retries once with combined storage_deposit + ft_transfer on not registered', async () => {
    const receiverId =
      'd33a5cab045d22c34157d22744aeabce203d260767fa096224d327e502b81aa7'

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(rpcCallFunctionResponse({ total: '1' }))
      .mockResolvedValueOnce(rpcCallFunctionResponse({ min: '2000' }))

    nearWalletMock.signAndSendTransaction
      .mockRejectedValueOnce(
        new Error(
          `Smart contract panicked: The account ${receiverId} is not registered`,
        ),
      )
      .mockResolvedValueOnce({
        transaction: { hash: 'tx-retry' },
      })

    const { useNearChain } = await import('./useNearChain')
    const { result } = renderHook(() => useNearChain())

    const res = await result.current.sendNep141Transfer({
      assetId: '1cs_v1:near:nep141:usdt.tether-token.near',
      to: receiverId,
      amount: '1000000',
    })

    expect(res).toEqual({ hash: 'tx-retry' })
    expect(nearWalletMock.signAndSendTransaction).toHaveBeenCalledTimes(2)
    expect(
      nearWalletMock.signAndSendTransaction.mock.calls[0]?.[0]?.actions?.[0]
        ?.params?.methodName,
    ).toBe('ft_transfer')
    expect(
      nearWalletMock.signAndSendTransaction.mock.calls[1]?.[0]?.actions?.[0]
        ?.params?.methodName,
    ).toBe('storage_deposit')
    expect(
      nearWalletMock.signAndSendTransaction.mock.calls[1]?.[0]?.actions?.[1]
        ?.params?.methodName,
    ).toBe('ft_transfer')
  })

  it('surfaces a clear message when storage registration lacks NEAR balance', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(rpcCallFunctionResponse(null))
      .mockResolvedValueOnce(rpcCallFunctionResponse({ min: '2000' }))

    nearWalletMock.signAndSendTransaction.mockRejectedValueOnce(
      new Error('insufficient balance for storage deposit'),
    )

    const { useNearChain } = await import('./useNearChain')
    const { result } = renderHook(() => useNearChain())

    await expect(
      result.current.sendNep141Transfer({
        assetId: '1cs_v1:near:nep141:usdt.tether-token.near',
        to: 'deposit.near',
        amount: '1000000',
      }),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'STORAGE_DEPOSIT_INSUFFICIENT',
        },
        user: {
          message:
            'Not enough NEAR to register the deposit address for this token. Add a small NEAR balance and retry.',
        },
      },
    })
  })

  it('returns WALLET.NOT_CONNECTED when signing without a connected NEAR wallet', async () => {
    nearWalletMock.accountId = undefined

    const { useNearChain } = await import('./useNearChain')
    const { result } = renderHook(() => useNearChain())

    await expect(
      result.current.signMessage({
        message: 'hello',
        recipient: 'example.near',
        nonce: Uint8Array.from([1, 2, 3]),
      }),
    ).rejects.toMatchObject({
      appError: {
        machine: {
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
        },
      },
    })
  })
})
