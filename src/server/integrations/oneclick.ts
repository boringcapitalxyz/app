import { z } from 'zod'

import { getServerEnv } from '@/server/env'
import { fetchJson } from '@/server/lib/http'

type JsonRecord = Record<string, unknown>

function optionalNonEmptyString() {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    return trimmed.length ? trimmed : undefined
  }, z.string().min(1).optional())
}

function optionalFiniteNumber() {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    if (!trimmed.length) return undefined
    const num = Number(trimmed)
    return Number.isFinite(num) ? num : v
  }, z.number().finite().optional())
}

function optionalArray<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return undefined
    return v
  }, z.array(schema).optional())
}

const OneClickTokenResponseSchema = z.object({
  assetId: z.string().min(1),
  decimals: z.number().int().nonnegative(),
  blockchain: z.string().min(1),
  symbol: z.string().min(1),
  price: z.number().finite(),
  priceUpdatedAt: z.string().min(1),
  contractAddress: z.string().min(1).optional(),
  volume24hUsd: optionalFiniteNumber(),
  volumeUsd24h: optionalFiniteNumber(),
  usdVolume24h: optionalFiniteNumber(),
  dailyVolumeUsd: optionalFiniteNumber(),
  volume24h: optionalFiniteNumber(),
})
export type OneClickTokenResponse = z.infer<typeof OneClickTokenResponseSchema>

const OneClickQuoteSchema = z
  .object({
    depositAddress: z.string().min(1).optional(),
    depositMemo: z.string().min(1).optional(),
    amountIn: z.string().min(1),
    amountInFormatted: z.string().min(1),
    amountInUsd: z.string().min(1),
    minAmountIn: z.string().min(1).optional(),
    amountOut: z.string().min(1),
    amountOutFormatted: z.string().min(1),
    amountOutUsd: z.string().min(1),
    minAmountOut: z.string().min(1).optional(),
    timeEstimate: z.number().finite(),
  })
  .passthrough()

const OneClickQuoteResponseSchema = z
  .object({
    correlationId: z.string().min(1),
    timestamp: z.string().min(1),
    signature: z.string().min(1),
    quote: OneClickQuoteSchema,
  })
  .passthrough()
export type OneClickQuoteResponse = z.infer<typeof OneClickQuoteResponseSchema>

const OneClickTxHashSchema = z
  .object({
    hash: z.string().min(1),
    // 1Click can return an empty string (or null) here. Treat that as missing.
    explorerUrl: optionalNonEmptyString(),
  })
  .passthrough()

const OneClickSwapDetailsSchema = z
  .object({
    // The near-intents spec defines these fields as strings/numbers, but the
    // API may return nulls in non-terminal statuses. Treat null/empty as
    // missing.
    amountIn: optionalNonEmptyString(),
    amountInFormatted: optionalNonEmptyString(),
    amountOut: optionalNonEmptyString(),
    amountOutFormatted: optionalNonEmptyString(),
    slippage: optionalFiniteNumber(),
    intentHashes: optionalArray(z.string().min(1)),
    nearTxHashes: optionalArray(z.string().min(1)),
    originChainTxHashes: optionalArray(OneClickTxHashSchema),
    destinationChainTxHashes: optionalArray(OneClickTxHashSchema),
    refundedAmount: optionalNonEmptyString(),
    refundReason: optionalNonEmptyString(),
    depositedAmount: optionalNonEmptyString(),
  })
  .passthrough()

const OneClickStatusResponseSchema = z
  .object({
    correlationId: optionalNonEmptyString(),
    status: z.enum([
      'PENDING_DEPOSIT',
      'KNOWN_DEPOSIT_TX',
      'PROCESSING',
      'SUCCESS',
      'INCOMPLETE_DEPOSIT',
      'REFUNDED',
      'FAILED',
    ]),
    updatedAt: z.string().min(1),
    swapDetails: z.preprocess((v) => {
      if (v === null || v === undefined) return undefined
      return v
    }, OneClickSwapDetailsSchema.optional()),
  })
  .passthrough()
export type OneClickStatusResponse = z.infer<
  typeof OneClickStatusResponseSchema
>

function getOneClickBaseUrl(): string {
  const env = getServerEnv()
  if (!env.ONECLICK_BASE_URL) {
    throw new Error('Missing `ONECLICK_BASE_URL` (set it in app/.env)')
  }
  return env.ONECLICK_BASE_URL.replace(/\/$/, '')
}

function getOneClickHeaders(): HeadersInit {
  const env = getServerEnv()
  const headers: HeadersInit = { 'content-type': 'application/json' }

  if (env.ONECLICK_API_KEY) {
    headers.authorization = `Bearer ${env.ONECLICK_API_KEY}`
  }

  return headers
}

export async function oneClickQuote(
  body: JsonRecord,
): Promise<OneClickQuoteResponse> {
  const url = `${getOneClickBaseUrl()}/v0/quote`
  const res = await fetchJson<unknown>(url, {
    method: 'POST',
    headers: getOneClickHeaders(),
    body: JSON.stringify(body),
  })
  return OneClickQuoteResponseSchema.parse(res)
}

export async function oneClickStatus(
  params: Record<string, string>,
): Promise<OneClickStatusResponse> {
  const url = new URL(`${getOneClickBaseUrl()}/v0/status`)
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value)
  }
  const res = await fetchJson<unknown>(url, {
    headers: getOneClickHeaders(),
  })
  return OneClickStatusResponseSchema.parse(res)
}

export async function oneClickSubmitDepositTx(
  body: JsonRecord,
): Promise<unknown> {
  const url = `${getOneClickBaseUrl()}/v0/deposit/submit`
  return fetchJson(url, {
    method: 'POST',
    headers: getOneClickHeaders(),
    body: JSON.stringify(body),
  })
}

export async function oneClickTokens(): Promise<Array<OneClickTokenResponse>> {
  const url = `${getOneClickBaseUrl()}/v0/tokens`
  const res = await fetchJson<unknown>(url, {
    headers: getOneClickHeaders(),
  })
  return z.array(OneClickTokenResponseSchema).parse(res)
}
