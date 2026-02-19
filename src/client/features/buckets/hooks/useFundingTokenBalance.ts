import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createPublicClient, erc20Abi, http, isAddress } from 'viem'
import {
  arbitrum,
  avalanche,
  base,
  bsc,
  gnosis,
  mainnet,
  optimism,
  polygon,
} from 'wagmi/chains'
import type { Chain } from 'viem'

import type { DepositToken } from '@/client/features/deposit'
import { clientEnv } from '@/client/env'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { formatBaseUnits } from '@/shared/domain/units'

const EVM_CHAIN_BY_SLUG: Record<string, Chain> = {
  eth: mainnet,
  base,
  arb: arbitrum,
  op: optimism,
  bsc,
  pol: polygon,
  avax: avalanche,
  gnosis,
}

const SOL_TRANSFER_ASSET_ID_REGEX =
  /^1cs_v1:sol:spl:(?<mint>[1-9A-HJ-NP-Za-km-z]+)$/
const EVM_TRANSFER_ASSET_ID_REGEX =
  /^1cs_v1:(?<chain>[a-z0-9]+):erc20:(?<contract>0x[a-fA-F0-9]{40})$/

function getRequiredWalletChainType(
  token: DepositToken,
): 'near' | 'solana' | 'evm' | null {
  const chain = token.blockchain.trim().toLowerCase()
  if (chain === 'near') return 'near'
  if (chain === 'sol') return 'solana'
  if (chain in EVM_CHAIN_BY_SLUG) return 'evm'
  return null
}

function getSolanaMintAddress(token: DepositToken): string | null {
  const transferAssetId = token.transferAssetId?.trim() ?? ''
  const match = transferAssetId.match(SOL_TRANSFER_ASSET_ID_REGEX)?.groups as
    | { mint?: string }
    | undefined
  const mint = match?.mint?.trim()
  if (mint) return mint
  const fallback = token.contractAddress?.trim()
  return fallback ? fallback : null
}

function getEvmTokenContract(token: DepositToken): {
  chainSlug: string
  contract: `0x${string}`
} | null {
  const transferAssetId = token.transferAssetId?.trim() ?? ''
  const match = transferAssetId.match(EVM_TRANSFER_ASSET_ID_REGEX)?.groups as
    | { chain?: string; contract?: string }
    | undefined
  const chainSlug = match?.chain?.trim().toLowerCase()
  const contractRaw = match?.contract?.trim()

  if (chainSlug && contractRaw && isAddress(contractRaw)) {
    return { chainSlug, contract: contractRaw }
  }

  const fallbackChain = token.blockchain.trim().toLowerCase()
  const fallbackContract = token.contractAddress?.trim()
  if (fallbackContract && isAddress(fallbackContract)) {
    return { chainSlug: fallbackChain, contract: fallbackContract }
  }

  return null
}

async function fetchSolanaSplBalanceBaseUnits(args: {
  owner: string
  mint: string
}): Promise<bigint> {
  const endpoint = clientEnv.SOLANA_RPC_ENDPOINT

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'bucket:solana-balance',
      method: 'getTokenAccountsByOwner',
      params: [args.owner, { mint: args.mint }, { encoding: 'jsonParsed' }],
    }),
  })

  const json = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(
      `Solana RPC failed (${res.status}): ${JSON.stringify(json)}`,
    )
  }
  if (json?.error) {
    throw new Error(json.error?.message ?? 'Solana RPC error')
  }

  const accounts = (json?.result?.value ?? []) as Array<any>
  let sum = 0n
  for (const item of accounts) {
    const amount = item?.account?.data?.parsed?.info?.tokenAmount?.amount
    if (typeof amount !== 'string') continue
    try {
      sum += BigInt(amount)
    } catch {
      // ignore malformed amounts
    }
  }
  return sum
}

function isRateLimitedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  return /\b429\b|too many requests|rate.?limit/i.test(msg)
}

function formatBalanceError(error: unknown): string {
  if (isRateLimitedError(error)) {
    return 'Solana RPC is rate-limited. Max is temporarily unavailable; try again shortly.'
  }
  return error instanceof Error ? error.message : String(error)
}

export function useFundingTokenBalance({
  token,
}: {
  token: DepositToken | null
}): {
  maxSpendAmount: string | null
  isLoading: boolean
  isRefreshing: boolean
  errorMessage: string | null
  refetch: () => Promise<void>
} {
  const trpc = useTRPC()
  const wallet = useWallet()

  const tokenRequiredWalletType = useMemo(() => {
    if (!token) return null
    return getRequiredWalletChainType(token)
  }, [token])

  const nearAccountId = wallet.statesByChain.near?.address
  const solanaAddress = wallet.statesByChain.solana?.address
  const evmAddress = wallet.statesByChain.evm?.address

  const shouldQueryNear =
    Boolean(token) &&
    tokenRequiredWalletType === 'near' &&
    Boolean(nearAccountId)

  const shouldQuerySolana =
    Boolean(token) &&
    tokenRequiredWalletType === 'solana' &&
    Boolean(solanaAddress)

  const shouldQueryEvm =
    Boolean(token) && tokenRequiredWalletType === 'evm' && Boolean(evmAddress)

  const nearBalanceQuery = useQuery({
    ...trpc.wallet.getBalances.queryOptions({
      accountId: nearAccountId ?? 'missing',
      assetIds: token ? [token.id] : ['missing'],
    }),
    enabled: shouldQueryNear,
    refetchInterval: 20_000,
  })

  const solMint = token ? getSolanaMintAddress(token) : null
  const solBalanceQuery = useQuery({
    queryKey: ['wallet:solana:spl-balance', solanaAddress ?? '', solMint ?? ''],
    enabled: shouldQuerySolana && Boolean(solanaAddress) && Boolean(solMint),
    queryFn: async () => {
      return await fetchSolanaSplBalanceBaseUnits({
        owner: solanaAddress!,
        mint: solMint!,
      })
    },
    retry: (failureCount, error) => {
      if (isRateLimitedError(error)) return failureCount < 6
      return failureCount < 2
    },
    retryDelay: (attempt) =>
      Math.min(500 * 2 ** Math.max(attempt - 1, 0), 8000),
    staleTime: 20_000,
    refetchInterval: 20_000,
  })

  const evmContract = token ? getEvmTokenContract(token) : null
  const evmChain = evmContract
    ? (EVM_CHAIN_BY_SLUG[evmContract.chainSlug] ?? null)
    : null
  const evmBalanceQuery = useQuery({
    queryKey: [
      'wallet:evm:erc20-balance',
      evmAddress ?? '',
      evmContract?.chainSlug ?? '',
      evmContract?.contract ?? '',
    ],
    enabled:
      shouldQueryEvm &&
      Boolean(evmAddress) &&
      Boolean(evmContract) &&
      Boolean(evmChain) &&
      isAddress(evmAddress ?? ''),
    queryFn: async () => {
      const walletAddress = evmAddress!
      if (!isAddress(walletAddress)) {
        throw new Error(`Invalid EVM address: ${walletAddress}`)
      }
      if (!evmContract || !evmChain) {
        throw new Error('Missing EVM contract metadata')
      }

      const client = createPublicClient({
        chain: evmChain,
        transport: http(),
      })
      return await client.readContract({
        address: evmContract.contract,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [walletAddress],
      })
    },
    refetchInterval: 20_000,
  })

  const activeQuery = shouldQueryNear
    ? nearBalanceQuery
    : shouldQuerySolana
      ? solBalanceQuery
      : shouldQueryEvm
        ? evmBalanceQuery
        : null

  const balanceBase = useMemo(() => {
    if (!token) return null
    if (shouldQueryNear) {
      const balances = nearBalanceQuery.data?.balances
      if (!balances) return null
      const raw = balances[token.id]
      if (!raw) return 0n
      try {
        return BigInt(raw)
      } catch {
        return 0n
      }
    }

    if (shouldQuerySolana) return solBalanceQuery.data ?? null
    if (shouldQueryEvm) return evmBalanceQuery.data ?? null

    return null
  }, [
    evmBalanceQuery.data,
    nearBalanceQuery.data?.balances,
    shouldQueryEvm,
    shouldQueryNear,
    shouldQuerySolana,
    solBalanceQuery.data,
    token,
  ])

  const maxSpendAmount = useMemo(() => {
    if (!token) return null
    if (balanceBase === null) return null
    return formatBaseUnits(balanceBase, token.decimals)
  }, [balanceBase, token])

  const refetch = useCallback(async () => {
    if (!activeQuery) return
    await activeQuery.refetch()
  }, [activeQuery])

  return {
    maxSpendAmount,
    isLoading: Boolean(activeQuery?.isPending),
    isRefreshing: Boolean(activeQuery?.isFetching),
    errorMessage: activeQuery?.isError
      ? formatBalanceError(activeQuery.error)
      : null,
    refetch,
  }
}
