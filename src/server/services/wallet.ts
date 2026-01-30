import { fastNearMainnetRpc } from '@/server/integrations/fastnear'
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

export async function getIntentsBalances(args: {
  intentsAccountId: string
  tokenIds: Array<string>
  concurrency?: number
  fetcher?: (intentsAccountId: string, tokenId: string) => Promise<string>
}): Promise<{
  balances: Record<string, string>
  errors: Array<{ tokenId: string; message: string }>
}> {
  const concurrency = Math.max(1, Math.min(20, args.concurrency ?? 10))
  const tokenIds = Array.from(new Set(args.tokenIds.filter(Boolean))).slice(
    0,
    50,
  )

  const balances: Record<string, string> = {}
  const errors: Array<{ tokenId: string; message: string }> = []

  const fetcher = args.fetcher ?? getIntentsBalance

  for (let i = 0; i < tokenIds.length; i += concurrency) {
    const chunk = tokenIds.slice(i, i + concurrency)
    await Promise.all(
      chunk.map(async (tokenId) => {
        try {
          balances[tokenId] = await fetcher(args.intentsAccountId, tokenId)
        } catch (err) {
          balances[tokenId] = '0'
          errors.push({
            tokenId,
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }),
    )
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
