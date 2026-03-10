import { describe, expect, it } from 'vitest'

import {
  buildExitSellPlan,
  buildOneClickQuoteAppError,
  buildOneClickQuoteErrorMessage,
  buildSigningRequests,
  classifyOneClickQuoteError,
  isOneClickQuoteTooSmallOrUnroutableError,
} from './orderLifecycle.shared'
import type { UserChainType } from './orderLifecycle.types'
import type { Order } from '@/shared/domain/types'
import {
  classifyOneClickQuoteError as classifyOneClickQuoteIntegrationError,
  getOneClickQuoteAmountFailure,
} from '@/server/integrations/oneclickErrors'
import { isAppError } from '@/server/lib/errors/appError'
import { HTTPError } from '@/server/lib/http'

type SigningRequest = ReturnType<typeof buildSigningRequests>[number]

type ParsedSigningPayload = {
  deadline: string
  intents?: Array<{
    intent: string
    receiver_id?: string
    tokens?: Record<string, string>
  }>
  signer_id: string
}

const DEADLINE_ISO = '2026-01-15T12:00:00.000Z'
const INTENTS_ACCOUNT_ID = 'alice.near' as Parameters<
  typeof buildSigningRequests
>[0]['intentsAccountId']
const CHAIN_TYPES: Array<UserChainType> = ['evm', 'solana', 'near', 'webauthn']

function makeSwapLeg(
  overrides: Partial<Order['swapLegs'][number]> = {},
): Order['swapLegs'][number] {
  return {
    destinationAssetId: 'nep141:btc.omft.near',
    depositAddress: 'deposit.near',
    depositType: 'INTENTS',
    fundingTokenId: 'nep141:usdt.tether-token.near',
    amountIn: '1000000',
    amountInFormatted: '1',
    minAmountOut: '950000',
    amountOutFormatted: '0.95',
    status: 'PENDING_DEPOSIT',
    ...overrides,
  }
}

function makeOrder(
  legs: Order['quote']['legs'],
  overrides: Partial<Order> = {},
): Order {
  return {
    id: 'order-id',
    investmentId: 'investment-id',
    bucketId: 'left-curve',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    status: 'SUCCESS',
    intentsAccountId: 'alice.near',
    quote: {
      bucketId: 'left-curve',
      fundingTokenId: 'nep141:usdt.tether-token.near',
      kind: 'INVEST',
      spendAmount: '1',
      slippageBps: 50,
      legs,
      disclaimer: 'test',
    },
    swapLegs: [makeSwapLeg()],
    ...overrides,
  }
}

function parseSigningPayload(request: SigningRequest): ParsedSigningPayload {
  switch (request.messageType) {
    case 'ERC191':
      return JSON.parse(request.message) as ParsedSigningPayload
    case 'SOLANA': {
      const payload = Buffer.from(request.message, 'base64').toString('utf8')
      return JSON.parse(payload) as ParsedSigningPayload
    }
    case 'NEP413':
      return JSON.parse(request.message) as ParsedSigningPayload
    case 'WEBAUTHN': {
      if (!request.payload) {
        throw new Error('Missing WEBAUTHN payload')
      }
      return JSON.parse(request.payload) as ParsedSigningPayload
    }
  }
}

function makeHttpError(args: {
  status: number
  statusText: string
  details: string
}): HTTPError {
  return new HTTPError({
    message: `HTTP ${args.status} ${args.statusText} for https://1click.chaindefuser.com/v0/quote: ${args.details}`,
    status: args.status,
    statusText: args.statusText,
    url: 'https://1click.chaindefuser.com/v0/quote',
    responseMessage: args.details,
  })
}

describe('1Click quote error helpers', () => {
  it('classifies 400 amount-too-low errors as TOO_SMALL_OR_UNROUTABLE', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'amount is too low for bridge',
    })

    expect(classifyOneClickQuoteIntegrationError(err)).toMatchObject({
      kind: 'TOO_SMALL_OR_UNROUTABLE',
      amountFailure: {
        kind: 'ROUTE_AMOUNT_TOO_SMALL',
      },
      upstreamStatus: 400,
    })
    expect(classifyOneClickQuoteError(err)).toBe('TOO_SMALL_OR_UNROUTABLE')
    expect(isOneClickQuoteTooSmallOrUnroutableError(err)).toBe(true)
  })

  it('captures minimum bridge amounts when oneclick returns them', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'Amount is too low for bridge, try at least 10000',
    })

    expect(getOneClickQuoteAmountFailure(err)).toEqual({
      kind: 'MIN_BRIDGE_AMOUNT',
      minimumBase: 10000n,
      minimumDisplayAmount: '10000',
    })
    expect(classifyOneClickQuoteIntegrationError(err)).toMatchObject({
      kind: 'TOO_SMALL_OR_UNROUTABLE',
      amountFailure: {
        kind: 'MIN_BRIDGE_AMOUNT',
        minimumBase: 10000n,
        minimumDisplayAmount: '10000',
      },
      upstreamStatus: 400,
    })
  })

  it('classifies generic 400 failed-quote errors as TOO_SMALL_OR_UNROUTABLE', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'Failed to get quote',
    })

    expect(classifyOneClickQuoteIntegrationError(err)).toMatchObject({
      kind: 'TOO_SMALL_OR_UNROUTABLE',
      upstreamStatus: 400,
    })
    expect(getOneClickQuoteAmountFailure(err)).toEqual({
      kind: 'ROUTE_AMOUNT_TOO_SMALL',
    })
    expect(classifyOneClickQuoteError(err)).toBe('TOO_SMALL_OR_UNROUTABLE')
  })

  it('classifies no-liquidity errors as NO_LIQUIDITY', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'No liquidity available',
    })

    expect(classifyOneClickQuoteIntegrationError(err)).toMatchObject({
      kind: 'NO_LIQUIDITY',
      upstreamStatus: 400,
    })
    expect(classifyOneClickQuoteError(err)).toBe('NO_LIQUIDITY')
  })

  it('classifies upstream/network failures as UPSTREAM_UNAVAILABLE', () => {
    const httpErr = makeHttpError({
      status: 503,
      statusText: 'Service Unavailable',
      details: 'temporarily unavailable',
    })
    const networkErr = new Error('fetch failed')

    expect(classifyOneClickQuoteIntegrationError(httpErr)).toMatchObject({
      kind: 'UPSTREAM_UNAVAILABLE',
      upstreamStatus: 503,
    })
    expect(classifyOneClickQuoteIntegrationError(networkErr)).toMatchObject({
      kind: 'UPSTREAM_UNAVAILABLE',
      retryable: true,
    })
    expect(classifyOneClickQuoteError(httpErr)).toBe('UPSTREAM_UNAVAILABLE')
    expect(classifyOneClickQuoteError(networkErr)).toBe('UPSTREAM_UNAVAILABLE')
  })

  it('formats invest preview errors with actionable guidance', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'Failed to get quote correlationId=abc',
    })

    expect(
      buildOneClickQuoteErrorMessage({
        err,
        context: 'INVEST_PREVIEW',
      }),
    ).toBe(
      'Amount too small for one or more routes. Increase amount or reduce split complexity. Try a larger spend amount or fewer funding tokens.',
    )
  })

  it('formats exit errors with partial-exit compatible messaging', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'amount is too low for bridge',
    })

    expect(
      buildOneClickQuoteErrorMessage({
        err,
        context: 'EXIT',
      }),
    ).toBe('Exit amount is too low to bridge on available routes.')
  })

  it('formats no-liquidity errors with actionable guidance', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'No liquidity available correlationId=abc',
    })

    expect(
      buildOneClickQuoteErrorMessage({
        err,
        context: 'INVEST_PREVIEW',
      }),
    ).toBe(
      'No liquidity is currently available for one or more routes. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
    )
  })

  it('formats invest no-liquidity errors with failing symbols when provided', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'No liquidity available',
    })

    expect(
      buildOneClickQuoteErrorMessage({
        err,
        context: 'INVEST_PREVIEW',
        liquiditySymbols: ['DOGE', 'DOGE', 'WBNB'],
      }),
    ).toBe(
      'No liquidity is currently available for: DOGE, WBNB. Try funding with NEAR USDC or NEAR USDT, or choose a different bucket.',
    )
  })

  it('builds structured quote app errors with public liquidity symbols', () => {
    const err = makeHttpError({
      status: 400,
      statusText: 'Bad Request',
      details: 'No liquidity available',
    })

    const appError = buildOneClickQuoteAppError({
      err,
      context: 'INVEST_PREVIEW',
      liquiditySymbols: ['DOGE', 'DOGE', 'WBNB'],
      affectedRoutes: ['route-a', 'route-a', 'route-b'],
      internalDebug: {
        quoteStage: 'preview',
      },
    })

    expect(appError.appError.machine).toMatchObject({
      domain: 'QUOTE',
      reason: 'NO_LIQUIDITY',
    })
    expect(appError.appError.debug).toMatchObject({
      liquiditySymbols: ['DOGE', 'WBNB'],
      affectedRoutes: ['route-a', 'route-b'],
    })
    expect(appError.internalDebug).toMatchObject({
      input: {
        quoteStage: 'preview',
      },
      upstream: expect.objectContaining({
        status: 400,
      }),
    })
  })
})

describe('buildExitSellPlan', () => {
  it('groups duplicate quote legs by assetId and sums base amounts', () => {
    const plan = buildExitSellPlan(
      makeOrder([
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 5000,
          spendAmount: '1',
          estimatedOutAmount: '100',
          token: { symbol: 'BTC' },
        },
        {
          assetId: 'nep141:eth.omft.near',
          weightBps: 5000,
          spendAmount: '1',
          estimatedOutAmount: '200',
          token: { symbol: 'ETH' },
        },
        {
          assetId: 'nep141:btc.omft.near',
          weightBps: 5000,
          spendAmount: '1',
          estimatedOutAmount: '300',
          token: { symbol: 'BTC' },
        },
      ]),
    )

    expect(plan).toEqual([
      {
        idx: 0,
        originAssetId: 'nep141:btc.omft.near',
        weightBps: 5000,
        token: { symbol: 'BTC' },
        amountBase: 400n,
      },
      {
        idx: 1,
        originAssetId: 'nep141:eth.omft.near',
        weightBps: 5000,
        token: { symbol: 'ETH' },
        amountBase: 200n,
      },
    ])
  })

  it('prefers executed out amounts over quoted estimates when available', () => {
    const plan = buildExitSellPlan(
      makeOrder(
        [
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 5000,
            spendAmount: '1',
            estimatedOutAmount: '100',
            token: { symbol: 'BTC' },
          },
          {
            assetId: 'nep141:eth.omft.near',
            weightBps: 5000,
            spendAmount: '1',
            estimatedOutAmount: '200',
            token: { symbol: 'ETH' },
          },
        ],
        {
          swapLegs: [
            makeSwapLeg({
              destinationAssetId: 'nep141:btc.omft.near',
              executedOutAmount: '90',
            }),
            makeSwapLeg({
              destinationAssetId: 'nep141:eth.omft.near',
              executedOutAmount: '180',
            }),
          ],
        },
      ),
    )

    expect(plan).toEqual([
      {
        idx: 0,
        originAssetId: 'nep141:btc.omft.near',
        weightBps: 5000,
        token: { symbol: 'BTC' },
        amountBase: 90n,
      },
      {
        idx: 1,
        originAssetId: 'nep141:eth.omft.near',
        weightBps: 5000,
        token: { symbol: 'ETH' },
        amountBase: 180n,
      },
    ])
  })

  it('throws when a leg is missing executed amount', () => {
    try {
      buildExitSellPlan(
        makeOrder([
          {
            assetId: 'nep141:btc.omft.near',
            weightBps: 10_000,
            spendAmount: '1',
          },
        ]),
      )
      throw new Error('Expected buildExitSellPlan to throw')
    } catch (error) {
      expect(isAppError(error)).toBe(true)
      if (!isAppError(error)) return

      expect(error.appError.machine).toMatchObject({
        domain: 'INVESTMENT',
        reason: 'STATE_NOT_CLOSABLE',
      })
      expect(error.appError.user.message).toBe(
        'Exit is not available for this investment (missing executed token amounts).',
      )
    }
  })
})

describe('buildSigningRequests', () => {
  it.each(CHAIN_TYPES)(
    'returns one aggregated signing request for multi-leg input (%s)',
    (userChainType) => {
      const swapLegs: Order['swapLegs'] = [
        makeSwapLeg({
          depositAddress: 'deposit-a.near',
          fundingTokenId: undefined,
          amountIn: '111',
        }),
        makeSwapLeg({
          depositAddress: 'deposit-b.near',
          fundingTokenId: 'nep141:usdc.fakes.near',
          amountIn: '222',
        }),
        makeSwapLeg({
          depositAddress: 'deposit-c.near',
          fundingTokenId: 'sol:usdc',
          amountIn: '333',
        }),
      ]

      const signingRequests = buildSigningRequests({
        swapLegs,
        fallbackFundingTokenId: 'nep141:fallback.near',
        intentsAccountId: INTENTS_ACCOUNT_ID,
        deadlineIso: DEADLINE_ISO,
        userChainType,
      })

      expect(signingRequests).toHaveLength(1)
      expect(signingRequests[0]?.legIndex).toBe(0)

      const payload = parseSigningPayload(signingRequests[0])
      expect(payload.signer_id).toBe(INTENTS_ACCOUNT_ID)
      expect(payload.deadline).toBe(DEADLINE_ISO)
      expect(payload.intents).toEqual([
        {
          intent: 'transfer',
          receiver_id: 'deposit-a.near',
          tokens: { 'nep141:fallback.near': '111' },
        },
        {
          intent: 'transfer',
          receiver_id: 'deposit-b.near',
          tokens: { 'nep141:usdc.fakes.near': '222' },
        },
        {
          intent: 'transfer',
          receiver_id: 'deposit-c.near',
          tokens: { 'sol:usdc': '333' },
        },
      ])
    },
  )

  it.each(CHAIN_TYPES)(
    'keeps single-leg behavior at one signing request (%s)',
    (userChainType) => {
      const signingRequests = buildSigningRequests({
        swapLegs: [
          makeSwapLeg({
            depositAddress: 'deposit-single.near',
            fundingTokenId: 'nep141:usdt.tether-token.near',
            amountIn: '999',
          }),
        ],
        fallbackFundingTokenId: 'nep141:fallback.near',
        intentsAccountId: INTENTS_ACCOUNT_ID,
        deadlineIso: DEADLINE_ISO,
        userChainType,
      })

      expect(signingRequests).toHaveLength(1)
      expect(signingRequests[0]?.legIndex).toBe(0)

      const payload = parseSigningPayload(signingRequests[0])
      expect(payload.intents).toEqual([
        {
          intent: 'transfer',
          receiver_id: 'deposit-single.near',
          tokens: { 'nep141:usdt.tether-token.near': '999' },
        },
      ])
    },
  )
})
