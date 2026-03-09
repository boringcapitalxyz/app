import type { AppError} from '@/server/lib/errors/appError';
import { fastNearMainnetRpc } from '@/server/integrations/fastnear'
import { getOrSetCache } from '@/server/lib/cache'
import { isAppError } from '@/server/lib/errors/appError'
import { normalizeUnknownError } from '@/server/lib/errors/normalizeUnknownError'
import { getCanonicalBucketComponentAssetIdMap } from '@/server/services/componentAssetCanonicalization'
import { INTENTS_CONTRACT_ID } from '@/shared/near/constants'

/**
 * Prefix for NEP-141 fungible token asset IDs
 */
export const NEP141_PREFIX = 'nep141:'

/**
 * Prefix for NEP-245 multi-token asset IDs
 */
export const NEP245_PREFIX = 'nep245:'

/**
 * Encodes arguments as a Base64-encoded JSON string for NEAR RPC calls
 */
function encodeArgsBase64(args: unknown): string {
  return Buffer.from(JSON.stringify(args)).toString('base64')
}

/**
 * Decodes a byte array from NEAR RPC response into a JSON value
 */
function decodeJsonFromBytes(bytes: Array<number>): unknown {
  const text = Buffer.from(bytes).toString('utf-8')
  return JSON.parse(text)
}

type NearRpc = (method: string, params?: unknown) => Promise<unknown>

function attachBalanceEntityId(error: AppError, entityId: string): AppError {
  if (!error.appError.debug.entityId) {
    error.appError.debug.entityId = entityId
  }
  if (!error.internalDebug.entityId) {
    error.internalDebug.entityId = entityId
  }
  return error
}

function normalizeBalanceLookupError(
  error: unknown,
  entityId: string,
): AppError {
  const appError = isAppError(error)
    ? error
    : normalizeUnknownError({
        error,
        fallback: {
          domain: 'WALLET',
          reason: 'BALANCE_QUERY_FAILED',
        },
      })

  return attachBalanceEntityId(appError, entityId)
}

function parseMtTokensForOwnerResponse(decoded: unknown): Array<string> {
  if (!Array.isArray(decoded)) return []

  const out: Array<string> = []
  const seen = new Set<string>()

  for (const entry of decoded) {
    let tokenId: string | null = null
    if (typeof entry === 'string') {
      tokenId = entry.trim()
    } else if (entry && typeof entry === 'object') {
      const maybeTokenId = (entry as { token_id?: unknown }).token_id
      if (typeof maybeTokenId === 'string') tokenId = maybeTokenId.trim()
    }

    if (!tokenId) continue
    if (seen.has(tokenId)) continue
    seen.add(tokenId)
    out.push(tokenId)
  }

  return out
}

/**
 * Fetches the native NEAR balance for an account in yoctoNEAR
 * @param accountId - The NEAR account ID to query
 * @returns The balance as a string in yoctoNEAR (1 NEAR = 10^24 yoctoNEAR)
 */
export async function getNearBalanceYocto(accountId: string): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'view_account',
    finality: 'final',
    account_id: accountId,
  })) as { amount?: string }

  if (!res.amount) {
    throw new Error('Malformed view_account response')
  }
  return res.amount
}

/**
 * Fetches the NEP-141 fungible token balance for an account
 * @param contractId - The NEP-141 token contract ID
 * @param accountId - The NEAR account ID to query
 * @returns The balance as a string in the token's base units
 */
export async function getNep141Balance(
  contractId: string,
  accountId: string,
): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'call_function',
    finality: 'final',
    account_id: contractId,
    method_name: 'ft_balance_of',
    args_base64: encodeArgsBase64({ account_id: accountId }),
  })) as { result?: Array<number> }

  if (!Array.isArray(res.result)) {
    throw new Error('Malformed call_function response')
  }
  const decoded = decodeJsonFromBytes(res.result)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number') return String(decoded)
  throw new Error('Unexpected ft_balance_of return type')
}

/**
 * Fetches the Intents multi-token balance for an account
 * @param intentsAccountId - The Intents account ID to query
 * @param tokenId - The token ID within the Intents contract
 * @returns The balance as a string in the token's base units
 */
export async function getIntentsBalance(
  intentsAccountId: string,
  tokenId: string,
): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'call_function',
    finality: 'final',
    account_id: INTENTS_CONTRACT_ID,
    method_name: 'mt_balance_of',
    args_base64: encodeArgsBase64({
      account_id: intentsAccountId,
      token_id: tokenId,
    }),
  })) as { result?: Array<number> }

  if (!Array.isArray(res.result)) {
    throw new Error('Malformed call_function response')
  }
  const decoded = decodeJsonFromBytes(res.result)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number') return String(decoded)
  throw new Error('Unexpected mt_balance_of return type')
}

export async function getIntentsOwnedTokenIds(args: {
  intentsAccountId: string
  /**
   * Upper bound on how many token IDs to return. Defaults to 500 and is capped
   * to 2000 to avoid excessive RPC/CPU work.
   */
  limit?: number
  /**
   * Injected for tests.
   */
  rpc?: NearRpc
}): Promise<Array<string>> {
  const rawLimit = args.limit ?? 500
  const limit = Math.max(1, Math.min(2000, Math.trunc(rawLimit)))

  return getOrSetCache({
    key: `intents:owned-token-ids:${args.intentsAccountId}:${limit}`,
    ttlMs: 30_000,
    factory: async () => {
      const rpc = args.rpc ?? fastNearMainnetRpc
      const pageSize = 200

      const out: Array<string> = []
      const seen = new Set<string>()

      let fromIndex = 0
      while (out.length < limit) {
        const remaining = limit - out.length
        const fetchLimit = Math.max(1, Math.min(pageSize, remaining))

        const res = (await rpc('query', {
          request_type: 'call_function',
          finality: 'final',
          account_id: INTENTS_CONTRACT_ID,
          method_name: 'mt_tokens_for_owner',
          args_base64: encodeArgsBase64({
            account_id: args.intentsAccountId,
            from_index: String(fromIndex),
            limit: fetchLimit,
          }),
        })) as { result?: Array<number> }

        if (!Array.isArray(res.result)) {
          throw new Error('Malformed call_function response')
        }

        const decoded = decodeJsonFromBytes(res.result)
        const page = parseMtTokensForOwnerResponse(decoded)
        if (page.length === 0) break

        const beforeAppend = out.length
        for (const tokenId of page) {
          if (out.length >= limit) break
          if (seen.has(tokenId)) continue
          seen.add(tokenId)
          out.push(tokenId)
        }

        fromIndex += page.length

        // Defensive: stop if contract starts returning duplicates or ignores
        // paging params.
        if (out.length === beforeAppend) break
      }

      return out
    },
  })
}

export async function getIntentsBalances(args: {
  intentsAccountId: string
  tokenIds: Array<string>
  concurrency?: number
  fetcher?: (intentsAccountId: string, tokenId: string) => Promise<string>
  resolveAliases?: (tokenIds: Array<string>) => Promise<Map<string, string>>
}): Promise<{
  balances: Record<string, string>
  errors: Array<{ tokenId: string; error: AppError }>
}> {
  const concurrency = Math.max(1, Math.min(20, args.concurrency ?? 10))
  const requestedTokenIds = Array.from(new Set(args.tokenIds.filter(Boolean)))
    .slice(0, 50)
    .map((tokenId) => tokenId.trim())
    .filter(Boolean)

  const resolveAliases =
    args.resolveAliases ?? getCanonicalBucketComponentAssetIdMap
  const canonicalByRequested = await resolveAliases(requestedTokenIds).catch(
    () => new Map<string, string>(),
  )

  const candidateIdsByRequested = new Map<string, Array<string>>()
  const candidateIds: Array<string> = []
  const seenCandidates = new Set<string>()

  for (const tokenId of requestedTokenIds) {
    const canonicalTokenId = canonicalByRequested.get(tokenId) ?? tokenId
    const candidates =
      canonicalTokenId !== tokenId ? [canonicalTokenId, tokenId] : [tokenId]
    candidateIdsByRequested.set(tokenId, candidates)

    for (const candidateId of candidates) {
      if (seenCandidates.has(candidateId)) continue
      seenCandidates.add(candidateId)
      candidateIds.push(candidateId)
    }
  }

  const candidateBalances: Partial<Record<string, string>> = {}
  const candidateErrors: Partial<Record<string, AppError>> = {}

  const fetcher = args.fetcher ?? getIntentsBalance

  for (let i = 0; i < candidateIds.length; i += concurrency) {
    const chunk = candidateIds.slice(i, i + concurrency)
    await Promise.all(
      chunk.map(async (tokenId) => {
        try {
          candidateBalances[tokenId] = await fetcher(
            args.intentsAccountId,
            tokenId,
          )
        } catch (err) {
          candidateBalances[tokenId] = '0'
          candidateErrors[tokenId] = normalizeBalanceLookupError(err, tokenId)
        }
      }),
    )
  }

  const balances: Record<string, string> = {}
  const errors: Array<{ tokenId: string; error: AppError }> = []

  for (const tokenId of requestedTokenIds) {
    const candidates = candidateIdsByRequested.get(tokenId) ?? [tokenId]
    let bestRaw: string | null = null
    let bestBase: bigint | null = null
    let hasSuccessfulFetch = false

    for (const candidateId of candidates) {
      const raw = candidateBalances[candidateId]
      if (raw === undefined) continue
      if (!Object.hasOwn(candidateErrors, candidateId)) {
        hasSuccessfulFetch = true
      }

      let base: bigint | null = null
      try {
        base = BigInt(raw)
      } catch {
        base = null
      }

      if (bestRaw === null) {
        bestRaw = raw
        bestBase = base
        continue
      }

      if (base !== null && (bestBase === null || base > bestBase)) {
        bestRaw = raw
        bestBase = base
      }
    }

    balances[tokenId] = bestRaw ?? '0'

    if (!hasSuccessfulFetch) {
      const error = candidates
        .map((candidateId) => candidateErrors[candidateId])
        .find(Boolean)
      if (error) {
        errors.push({
          tokenId,
          error: attachBalanceEntityId(error, tokenId),
        })
      }
    }
  }

  return { balances, errors }
}

/**
 * Parses a NEP-245 asset ID into contract ID and token ID
 * Format: nep245:contractId:tokenId
 * @param assetId - The full asset ID with nep245 prefix
 * @returns Tuple of [contractId, tokenId]
 */
export function parseNep245AssetId(assetId: string): [string, string] {
  const withoutPrefix = assetId.slice(NEP245_PREFIX.length)
  const colonIdx = withoutPrefix.indexOf(':')
  if (colonIdx === -1) {
    throw new Error(`Invalid NEP-245 asset ID format: ${assetId}`)
  }
  return [withoutPrefix.slice(0, colonIdx), withoutPrefix.slice(colonIdx + 1)]
}

/**
 * Fetches the NEP-245 multi-token balance for an account
 * @param contractId - The NEP-245 multi-token contract ID
 * @param tokenId - The token ID within the multi-token contract
 * @param accountId - The NEAR account ID to query
 * @returns The balance as a string in the token's base units
 */
export async function getNep245Balance(
  contractId: string,
  tokenId: string,
  accountId: string,
): Promise<string> {
  const res = (await fastNearMainnetRpc('query', {
    request_type: 'call_function',
    finality: 'final',
    account_id: contractId,
    method_name: 'mt_balance_of',
    args_base64: encodeArgsBase64({
      account_id: accountId,
      token_id: tokenId,
    }),
  })) as { result?: Array<number> }

  if (!Array.isArray(res.result)) {
    throw new Error('Malformed call_function response')
  }
  const decoded = decodeJsonFromBytes(res.result)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number') return String(decoded)
  throw new Error('Unexpected mt_balance_of return type')
}
