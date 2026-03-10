import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import {
  getSolverRelayApiKey,
  getSolverRelayRpcUrl,
} from '@/server/integrations/solverRelay'
import { createAppError } from '@/server/lib/errors/appError'
import {
  toHttpErrorResponse,
  toJsonRpcErrorResponse,
} from '@/server/lib/errors/toHttpResponse'
import { getOneClickTokenList } from '@/server/services/oneclickTokens'
import { formatBaseUnits } from '@/shared/domain/units'

const TIMEOUT_MS = 30_000
const MAX_FEE_USD_VALUE = 5

const quoteMethodSchema = z.object({
  method: z.literal('quote'),
})

const quoteRequestSchema = z.object({
  method: z.literal('quote'),
  params: z
    .array(
      z.union([
        z.object({
          defuse_asset_identifier_out: z.string().min(1),
          defuse_asset_identifier_in: z.string().min(1),
          exact_amount_in: z
            .string()
            .regex(
              /^[0-9]+$/,
              'exact_amount_in must be a decimal integer string',
            ),
        }),
        z.object({
          defuse_asset_identifier_out: z.string().min(1),
          defuse_asset_identifier_in: z.string().min(1),
          exact_amount_out: z
            .string()
            .regex(
              /^[0-9]+$/,
              'exact_amount_out must be a decimal integer string',
            ),
        }),
      ]),
    )
    .min(1),
})

function parseJsonBody(text: string): unknown | null {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

async function isValidRequest(body: unknown): Promise<boolean> {
  const isQuoteRequest = quoteMethodSchema.safeParse(body).success
  if (!isQuoteRequest) return true
  return await validateQuoteRequest(body)
}

async function validateQuoteRequest(body: unknown): Promise<boolean> {
  const parsed = quoteRequestSchema.safeParse(body)
  if (!parsed.success) {
    // Reject quote payloads we do not support through this endpoint.
    return false
  }

  const quoteRequest = parsed.data.params[0]

  const isExactOut = 'exact_amount_out' in quoteRequest
  const amountRaw = isExactOut
    ? quoteRequest.exact_amount_out
    : quoteRequest.exact_amount_in
  const assetId = isExactOut
    ? quoteRequest.defuse_asset_identifier_out
    : quoteRequest.defuse_asset_identifier_in

  let amountBase: bigint
  try {
    amountBase = BigInt(amountRaw)
  } catch {
    return false
  }

  const tokens = await getOneClickTokenList()
  const token = tokens.find((candidate) => candidate.assetId === assetId)
  if (!token) return false

  const amount = Number(formatBaseUnits(amountBase, token.decimals))
  if (!Number.isFinite(amount)) return false

  const usdValue = amount * token.price
  if (!Number.isFinite(usdValue)) return false

  // Route is only used for fee quoting; reject large-value quote requests.
  return usdValue <= MAX_FEE_USD_VALUE
}

function buildUpstreamHeaders(request: Request): Headers {
  const headers = new Headers({
    'content-type': request.headers.get('content-type') ?? 'application/json',
  })

  const authHeader = request.headers.get('authorization')
  if (authHeader) {
    headers.set('authorization', authHeader)
    return headers
  }

  const apiKey = getSolverRelayApiKey()
  if (apiKey) {
    headers.set('authorization', `Bearer ${apiKey}`)
  }

  return headers
}

function toProxyResponseHeaders(upstreamResponse: Response): Headers {
  const headers = new Headers()

  upstreamResponse.headers.forEach((value, key) => {
    const normalized = key.toLowerCase()
    if (
      normalized === 'content-encoding' ||
      normalized === 'content-length' ||
      normalized === 'transfer-encoding'
    ) {
      return
    }

    headers.set(key, value)
  })

  return headers
}

function resolveRpcMethod(args: {
  request: Request
  body: unknown
}): string | null {
  const queryMethod = new URL(args.request.url).searchParams.get('method')
  if (typeof queryMethod === 'string' && queryMethod.trim()) {
    return queryMethod.trim()
  }

  if (typeof args.body === 'object' && args.body !== null) {
    const method = (args.body as { method?: unknown }).method
    if (typeof method === 'string' && method.trim()) {
      return method.trim()
    }
  }

  return null
}

export async function solverRelayRpcHandler(args: {
  request: Request
}): Promise<Response> {
  const { request } = args
  const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID()

  if (request.method !== 'POST') {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'METHOD_NOT_ALLOWED',
      }),
      requestId,
      path: '/api/solver_relay/rpc',
      allow: 'POST',
    })
  }

  const bodyText = await request.text()
  if (!bodyText) {
    return toJsonRpcErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_BODY_MISSING',
      }),
      requestId,
      path: '/api/solver_relay/rpc',
    })
  }

  const body = parseJsonBody(bodyText)
  if (!body) {
    return toJsonRpcErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_BODY_INVALID',
      }),
      requestId,
      path: '/api/solver_relay/rpc',
    })
  }

  const rpcMethod = resolveRpcMethod({ request, body })
  if (!rpcMethod) {
    return toJsonRpcErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_METHOD_MISSING',
      }),
      requestId,
      path: '/api/solver_relay/rpc',
    })
  }

  if (!(await isValidRequest(body))) {
    return toHttpErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: 'JSON_RPC_REQUEST_INVALID',
      }),
      requestId,
      path: '/api/solver_relay/rpc',
    })
  }

  try {
    const upstreamResponse = await fetch(
      getSolverRelayRpcUrl({ method: rpcMethod }),
      {
        method: 'POST',
        headers: buildUpstreamHeaders(request),
        body: bodyText,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    )

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: (() => {
        const headers = toProxyResponseHeaders(upstreamResponse)
        headers.set('x-request-id', requestId)
        return headers
      })(),
    })
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError'
    return toJsonRpcErrorResponse({
      error: createAppError({
        domain: 'TRANSPORT',
        reason: isTimeout ? 'REQUEST_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
        cause: err,
      }),
      requestId,
      path: '/api/solver_relay/rpc',
    })
  }
}

export const Route = createFileRoute('/api/solver_relay/rpc')({
  server: {
    handlers: {
      POST: solverRelayRpcHandler,
    },
  },
})
