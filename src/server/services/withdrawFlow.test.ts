import { authIdentity, messageFactory } from '@defuse-protocol/internal-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  getWithdrawStatus,
  prepareWithdraw,
  previewWithdraw,
} from './withdrawFlow'
import { NearDirectWithdrawalError } from '@/server/integrations/withdrawDirectErrors'

import { isAppError } from '@/server/lib/errors/appError'

const {
  getOneClickTokenListMock,
  getIntentsBalanceMock,
  oneClickQuoteMock,
  oneClickStatusMock,
  buildNearDirectWithdrawalIntentsMock,
} = vi.hoisted(() => ({
  getOneClickTokenListMock: vi.fn(),
  getIntentsBalanceMock: vi.fn(),
  oneClickQuoteMock: vi.fn(),
  oneClickStatusMock: vi.fn(),
  buildNearDirectWithdrawalIntentsMock: vi.fn(),
}))

vi.mock('@/server/services/oneclickTokens', () => ({
  getOneClickTokenList: getOneClickTokenListMock,
}))

vi.mock('@/server/services/wallet', () => ({
  getIntentsBalance: getIntentsBalanceMock,
}))

vi.mock('@/server/integrations/oneclick', () => ({
  oneClickQuote: oneClickQuoteMock,
  oneClickStatus: oneClickStatusMock,
  oneClickSubmitDepositTx: vi.fn(),
  oneClickTokens: vi.fn(),
}))

vi.mock('@/server/services/withdrawDirect', () => ({
  buildNearDirectWithdrawalIntents: buildNearDirectWithdrawalIntentsMock,
}))

beforeAll(async () => {
  process.env.ONECLICK_BASE_URL = 'https://example.com'

  const { resetServerEnvForTests } = await import('@/server/env')
  resetServerEnvForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  getOneClickTokenListMock.mockReset()
  getIntentsBalanceMock.mockReset()
  oneClickQuoteMock.mockReset()
  oneClickStatusMock.mockReset()
  buildNearDirectWithdrawalIntentsMock.mockReset()
})

function mockTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:usdc.near',
      decimals: 6,
      blockchain: 'near',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      decimals: 6,
      blockchain: 'eth',
      symbol: 'USDC',
      price: 1,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    },
  ])
}

function mockNearDirectTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'nep141:xrp.omft.near',
      decimals: 6,
      blockchain: 'xrp',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
}

function mockNearDirectCrossAssetTokenList() {
  getOneClickTokenListMock.mockResolvedValue([
    {
      assetId: 'solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
      decimals: 6,
      blockchain: 'sol',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      assetId: 'nep141:xrp.omft.near',
      decimals: 6,
      blockchain: 'xrp',
      symbol: 'XRP',
      price: 2,
      priceUpdatedAt: '2026-01-01T00:00:00.000Z',
    },
  ])
}

function buildTransferIntent() {
  const intent = messageFactory.makeInnerTransferMessage({
    tokenDeltas: [['nep141:xrp.omft.near', 100n]],
    signerId: authIdentity.authHandleToIntentsUserId('alice.near', 'near'),
    deadlineTimestamp: Date.parse('2026-01-01T00:00:00.000Z'),
    receiverId: 'bridge.near',
  }).intents?.[0]
  if (!intent || intent.intent !== 'transfer') {
    throw new Error('Failed to build transfer intent for test')
  }
  return intent
}

function makeNearDirectError(args: {
  kind: ConstructorParameters<typeof NearDirectWithdrawalError>[0]['kind']
  message?: string
  providerName?: string
  providerDetails?: string
  accountId?: string
}): NearDirectWithdrawalError {
  return new NearDirectWithdrawalError({
    kind: args.kind,
    message: args.message ?? args.kind,
    providerName: args.providerName,
    providerDetails: args.providerDetails,
    accountId: args.accountId,
  })
}

function previewNearDirectWithRejectedError(err: unknown) {
  mockNearDirectTokenList()
  getIntentsBalanceMock.mockResolvedValue('5000000')
  buildNearDirectWithdrawalIntentsMock.mockRejectedValue(err)

  return previewWithdraw({
    intentsAccountId: 'alice.near',
    originAssetId: 'nep141:xrp.omft.near',
    destinationAssetId: 'nep141:xrp.omft.near',
    destinationChain: 'near',
    amount: '0.001511',
    recipient: 'alice.near',
    slippageBps: 50,
  })
}

describe('withdrawFlow', () => {
  it('builds preview quote with recipientType in quote request', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        amountInUsd: '1',
        amountOut: '990000',
        amountOutFormatted: '0.99',
        amountOutUsd: '0.99',
        minAmountOut: '980000',
        timeEstimate: 25,
      },
    })

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    expect(result.amountIn).toBe('1000000')
    expect(result.amountOutFormatted).toBe('0.99')
    expect(result.quoteRequest.recipientType).toBe('DESTINATION_CHAIN')
  })

  it('prepare returns signing requests for publish', async () => {
    mockTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_1',
      quote: {
        depositAddress: 'deposit.near',
        amountIn: '1000000',
        amountInFormatted: '1',
        amountInUsd: '1',
        amountOut: '990000',
        amountOutFormatted: '0.99',
        amountOutUsd: '0.99',
        minAmountOut: '980000',
        timeEstimate: 25,
      },
    })

    const result = await prepareWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:usdc.near',
      destinationAssetId:
        '1cs_v1:eth:erc20:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      amount: '1',
      recipient: '0x1111111111111111111111111111111111111111',
      slippageBps: 50,
      userAddress: 'alice.near',
      userChainType: 'near',
    })

    expect(result.signingRequests).toHaveLength(1)
    expect(result.signingRequests[0]?.messageType).toBe('NEP413')
    expect(result.statusKey).not.toBeNull()
    if (!result.statusKey) {
      throw new Error('Expected oneclick prepare to return a status key')
    }
    expect(result.statusKey.depositAddress).toBe('deposit.near')
  })

  it('reads withdraw status from oneclick', async () => {
    oneClickStatusMock.mockResolvedValue({
      correlationId: 'cid_2',
      status: 'PROCESSING',
      updatedAt: '2026-01-01T00:02:00.000Z',
      swapDetails: {
        amountOutFormatted: '0.99',
      },
    })

    const result = await getWithdrawStatus({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })

    expect(oneClickStatusMock).toHaveBeenCalledWith({
      depositAddress: 'deposit.near',
      depositMemo: 'memo-1',
    })
    expect(result.status).toBe('PROCESSING')
    expect(result.updatedAt).toBe('2026-01-01T00:02:00.000Z')
  })

  it('builds near-direct preview for enabled asset on NEAR destination chain', async () => {
    mockNearDirectTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    buildNearDirectWithdrawalIntentsMock.mockResolvedValue({
      withdrawalParams: {
        assetId: 'nep141:xrp.omft.near',
        amount: 1_500_000n,
        destinationAddress: 'alice.near',
        feeInclusive: true,
        routeConfig: { route: 'near_withdrawal' },
      },
      feeEstimation: {
        amount: 1_000n,
      },
      feeAmountBase: 1_000n,
      amountOutBase: 1_499_000n,
      intents: [buildTransferIntent()],
    })

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:xrp.omft.near',
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'near',
      amount: '1.5',
      recipient: 'alice.near',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
    expect(buildNearDirectWithdrawalIntentsMock).toHaveBeenCalledWith({
      assetId: 'nep141:xrp.omft.near',
      amountBase: 1_500_000n,
      recipient: 'alice.near',
    })
    expect(result.executionMode).toBe('NEAR_DIRECT')
    expect(result.destinationChain).toBe('near')
    expect(result.feeAmount).toBe('1000')
    expect(result.amountOut).toBe('1499000')
    expect(result.correlationId.startsWith('near_direct:')).toBe(true)
  })

  it('prepare returns null statusKey for near-direct withdraw', async () => {
    mockNearDirectTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    buildNearDirectWithdrawalIntentsMock.mockResolvedValue({
      withdrawalParams: {
        assetId: 'nep141:xrp.omft.near',
        amount: 1_000_000n,
        destinationAddress: 'alice.near',
        feeInclusive: true,
        routeConfig: { route: 'near_withdrawal' },
      },
      feeEstimation: {
        amount: 1_000n,
      },
      feeAmountBase: 1_000n,
      amountOutBase: 999_000n,
      intents: [buildTransferIntent()],
    })

    const result = await prepareWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'nep141:xrp.omft.near',
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'near',
      amount: '1',
      recipient: 'alice.near',
      slippageBps: 50,
      userAddress: 'alice.near',
      userChainType: 'near',
    })

    expect(oneClickQuoteMock).not.toHaveBeenCalled()
    expect(result.preview.executionMode).toBe('NEAR_DIRECT')
    expect(result.statusKey).toBeNull()
    expect(result.signingRequests).toHaveLength(1)
    expect(result.signingRequests[0]?.messageType).toBe('NEP413')
  })

  it('uses oneclick for cross-asset XRP withdraw even when destination is near-direct capable', async () => {
    mockNearDirectCrossAssetTokenList()
    getIntentsBalanceMock.mockResolvedValue('5000000')
    oneClickQuoteMock.mockResolvedValue({
      correlationId: 'cid_cross_asset_1',
      timestamp: '2026-01-01T00:00:00.000Z',
      signature: 'sig_cross_asset_1',
      quote: {
        depositAddress: 'deposit.near',
        amountIn: '1511',
        amountInFormatted: '0.001511',
        amountInUsd: '0.003022',
        amountOut: '1500',
        amountOutFormatted: '0.0015',
        amountOutUsd: '0.003',
        minAmountOut: '1490',
        timeEstimate: 25,
      },
    })

    const result = await previewWithdraw({
      intentsAccountId: 'alice.near',
      originAssetId: 'solana:5cM5GGHdChkRBRTYUKKkFwVHLFD9LtRmedksYFVth4yM',
      destinationAssetId: 'nep141:xrp.omft.near',
      destinationChain: 'xrp',
      amount: '0.001511',
      recipient: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      slippageBps: 50,
    })

    expect(oneClickQuoteMock).toHaveBeenCalledTimes(1)
    expect(buildNearDirectWithdrawalIntentsMock).not.toHaveBeenCalled()
    expect(result.executionMode).toBe('ONECLICK')
    expect(result.destinationChain).toBe('xrp')
  })

  it('maps near-direct NO_QUOTE fee errors to a user-facing amount message', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'NO_QUOTE',
          message: 'Quote error.',
          providerName: 'QuoteError',
          providerDetails: 'NO_QUOTE',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'QUOTE',
        reason: 'ROUTE_AMOUNT_TOO_SMALL',
      })
      expect(error.appError.debug.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'amount',
          machine: expect.objectContaining({
            domain: 'VALIDATION',
            reason: 'FIELD_INVALID',
          }),
          user: {
            message:
              'No quote available for this withdraw amount. Try a larger amount.',
          },
        }),
      ])
      return true
    })
  })

  it('maps near-direct storage fee errors to the withdraw storage-fee reason', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'FEE_EXCEEDS_AMOUNT',
          message: 'Fee exceeds amount.',
          providerName: 'FeeExceedsAmountError',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WITHDRAW',
        reason: 'NEAR_DIRECT_STORAGE_FEE_EXCEEDS_AMOUNT',
      })
      return true
    })
  })

  it('maps near-direct missing account errors to RECIPIENT_INVALID', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'DESTINATION_ACCOUNT_MISSING',
          message: 'Destination account missing.',
          providerName: 'DestinationExplicitNearAccountDoesntExistError',
          accountId: 'missing.near',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WITHDRAW',
        reason: 'RECIPIENT_INVALID',
      })
      expect(error.internalDebug).toMatchObject({
        input: {
          providerKind: 'DESTINATION_ACCOUNT_MISSING',
          accountId: 'missing.near',
        },
      })
      return true
    })
  })

  it('maps near-direct invalid recipient errors to RECIPIENT_INVALID', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'INVALID_RECIPIENT',
          message: 'Invalid destination.',
          providerName: 'InvalidDestinationAddressForWithdrawalError',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WITHDRAW',
        reason: 'RECIPIENT_INVALID',
      })
      expect(error.appError.debug.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'recipient',
        }),
      ])
      return true
    })
  })

  it('maps near-direct minimum amount errors to the minimum-amount reason', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'MIN_AMOUNT',
          message: 'Below minimum amount.',
          providerName: 'MinWithdrawalAmountError',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WITHDRAW',
        reason: 'NEAR_DIRECT_MIN_AMOUNT',
      })
      return true
    })
  })

  it('maps near-direct unsupported asset errors to destination unsupported', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'UNSUPPORTED_ASSET',
          message: 'Unsupported asset.',
          providerName: 'UnsupportedAssetIdError',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'WITHDRAW',
        reason: 'DESTINATION_ASSET_UNSUPPORTED',
      })
      return true
    })
  })

  it('maps near-direct upstream failures to QUOTE.UPSTREAM_UNAVAILABLE', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'UPSTREAM_UNAVAILABLE',
          message: 'near rpc timeout',
          providerName: 'RpcTimeoutError',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'QUOTE',
        reason: 'UPSTREAM_UNAVAILABLE',
      })
      return true
    })
  })

  it('maps generic near-direct quote failures to QUOTE.REQUEST_FAILED', async () => {
    await expect(
      previewNearDirectWithRejectedError(
        makeNearDirectError({
          kind: 'QUOTE_REQUEST_FAILED',
          message: 'Quote error.',
          providerName: 'QuoteError',
          providerDetails: 'UNKNOWN',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return false

      expect(error.appError.machine).toMatchObject({
        domain: 'QUOTE',
        reason: 'REQUEST_FAILED',
      })
      return true
    })
  })
})
