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
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { clientEnv } from '@/client/env'
import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { presentAppError } from '@/client/ui/state/errorPresenter'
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

function createWalletBalanceClientError(args: {
  reason:
    | 'RATE_LIMITED'
    | 'BALANCE_QUERY_FAILED'
    | 'ADDRESS_INVALID'
    | 'ASSET_ID_INVALID'
  userMessage?: string
}) {
  return toAppErrorError(
    createClientAppError({
      domain: 'WALLET',
      reason: args.reason,
      userMessage: args.userMessage,
    }),
  )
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
    throw createWalletBalanceClientError({
      reason: res.status === 429 ? 'RATE_LIMITED' : 'BALANCE_QUERY_FAILED',
    })
  }
  if (json?.error) {
    const errorCode =
      typeof json.error?.code === 'number' ? json.error.code : null
    throw createWalletBalanceClientError({
      reason:
        errorCode === 429 || errorCode === -32005
          ? 'RATE_LIMITED'
          : 'BALANCE_QUERY_FAILED',
    })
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

export function useFundingTokenBalance({
  token,
}: {
  token: DepositToken | null
}): {
  maxSpendAmount: string | null
  isLoading: boolean
  isRefreshing: boolean
  error: PresentedAppError | null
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
    retry: (failureCount, error) =>
      presentAppError(error).appError.machine.reason === 'RATE_LIMITED'
        ? failureCount < 6
        : failureCount < 2,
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
        throw createWalletBalanceClientError({
          reason: 'ADDRESS_INVALID',
        })
      }
      if (!evmContract || !evmChain) {
        throw createWalletBalanceClientError({
          reason: 'ASSET_ID_INVALID',
        })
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

  const error = useMemo(() => {
    if (shouldQueryNear) {
      const nearErrors = nearBalanceQuery.data?.errors
      if (nearErrors && nearErrors.length > 0) {
        return presentAppError(nearErrors[0].error)
      }
    }

    if (activeQuery?.isError) return presentAppError(activeQuery.error)
    return null
  }, [
    activeQuery?.error,
    activeQuery?.isError,
    nearBalanceQuery.data?.errors,
    shouldQueryNear,
  ])

  return {
    maxSpendAmount,
    isLoading: Boolean(activeQuery?.isPending),
    isRefreshing: Boolean(activeQuery?.isFetching),
    error,
    errorMessage: error?.message ?? null,
    refetch,
  }
}
