import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import {
  evmAddressToIntentsAccountId,
  normalizeEvmAddress,
  solanaAddressToHex,
} from '@/client/integrations/wallet/shared/addressConversion'
import { useIntentsBalances } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { formatBaseUnits } from '@/shared/domain/units'

import { useFundingTokenBalance } from '@/client/features/baskets/hooks/useFundingTokenBalance'

type ConfirmBase = {
  basketId: string
  fundingTokenId: string
  spendAmount: string
  slippageBps: number
}

type ConfirmPayload = ConfirmBase & {
  intentsAccountId: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
  fundingWalletAddress?: string
}

type SupportedFundingWalletType = Extract<ChainType, 'near' | 'evm' | 'solana'>

const ALLOWED_FUNDING_SYMBOLS: ReadonlySet<string> = new Set(['USDC', 'USDT'])

const EVM_CHAIN_SLUGS: ReadonlySet<string> = new Set([
  'eth',
  'base',
  'arb',
  'op',
  'bsc',
  'pol',
  'avax',
  'gnosis',
])

function parseSlippageBps(raw: string, fallback: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(2000, Math.trunc(n)))
}

function isAllowedFundingToken(token: DepositToken): boolean {
  return ALLOWED_FUNDING_SYMBOLS.has(token.symbol.trim().toUpperCase())
}

function getTokenRequiredWalletChainType(
  token: DepositToken,
): SupportedFundingWalletType | null {
  const tokenChain = token.blockchain.trim().toLowerCase()
  if (tokenChain === 'near') return 'near'
  if (tokenChain === 'sol') return 'solana'
  if (EVM_CHAIN_SLUGS.has(tokenChain)) return 'evm'
  return null
}

function getWalletTypeLabel(type: SupportedFundingWalletType): string {
  if (type === 'near') return 'NEAR'
  if (type === 'solana') return 'Solana'
  return 'EVM'
}

function getWalletStateForToken(
  token: DepositToken,
  statesByChain: Partial<
    Record<ChainType, { chainType?: ChainType; address?: string }>
  >,
): { chainType?: ChainType; address?: string } {
  const required = getTokenRequiredWalletChainType(token)
  if (!required) return {}
  const state = statesByChain[required]
  return {
    chainType: required,
    address: state?.address,
  }
}

function buildConfirmPayload(
  base: ConfirmBase,
  token: DepositToken,
  walletState: { chainType?: ChainType; address?: string },
): ConfirmPayload | null {
  const chainType = walletState.chainType
  const address = walletState.address
  if (!chainType || !address) return null

  const tokenChain = token.blockchain.trim().toLowerCase()
  const isOriginChainToken = tokenChain !== 'near'

  if (!isOriginChainToken) {
    if (chainType !== 'near') return null
    return {
      ...base,
      intentsAccountId: address,
      depositType: 'INTENTS',
    }
  }

  if (tokenChain === 'sol') {
    if (chainType !== 'solana') return null
    const hex = solanaAddressToHex(address)
    if (!hex) return null
    return {
      ...base,
      intentsAccountId: hex,
      depositType: 'ORIGIN_CHAIN',
      fundingWalletAddress: address,
    }
  }

  if (!EVM_CHAIN_SLUGS.has(tokenChain)) return null
  if (chainType !== 'evm') return null

  const normalized = normalizeEvmAddress(address)
  if (!normalized) return null

  const intentsAccountId = evmAddressToIntentsAccountId(address)
  if (!intentsAccountId) return null

  return {
    ...base,
    intentsAccountId,
    depositType: 'ORIGIN_CHAIN',
    fundingWalletAddress: address,
  }
}

export function BasketOrderPanel({
  basketId,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  onInputsChange,
  onPreviewChange,
}: {
  basketId: string
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  onInputsChange?: (next: {
    fundingTokenId: string
    spendAmount: string
    slippageBps: string
    parsedSlippageBps: number
  }) => void
  onPreviewChange?: (preview: QuotePreview | null) => void
}) {
  const navigate = useNavigate()
  const trpc = useTRPC()
  const wallet = useWallet()

  const tokensQuery = useQuery(trpc.deposit.tokens.queryOptions())
  const allTokens = (tokensQuery.data ?? []) as Array<DepositToken>

  const nearAddress = wallet.statesByChain.near?.address
  const evmAddress = wallet.statesByChain.evm?.address
  const solanaAddress = wallet.statesByChain.solana?.address

  const hasConnectedFundingWallet = Boolean(
    nearAddress || evmAddress || solanaAddress,
  )

  const fundingTokens = useMemo(() => {
    const allowed = allTokens.filter(isAllowedFundingToken)
    if (!hasConnectedFundingWallet) return allowed

    return allowed.filter((t) => {
      const required = getTokenRequiredWalletChainType(t)
      if (required === 'near') return Boolean(nearAddress)
      if (required === 'evm') return Boolean(evmAddress)
      if (required === 'solana') return Boolean(solanaAddress)
      return false
    })
  }, [
    allTokens,
    evmAddress,
    hasConnectedFundingWallet,
    nearAddress,
    solanaAddress,
  ])

  const [fundingTokenId, setFundingTokenId] = useState<string>('')
  const [spendAmount, setSpendAmount] = useState(defaultSpendAmount)
  const [slippageBps, setSlippageBps] = useState(String(defaultSlippageBps))

  const parsedSlippageBps = useMemo(() => {
    return parseSlippageBps(slippageBps, defaultSlippageBps)
  }, [defaultSlippageBps, slippageBps])

  const [pendingConfirm, setPendingConfirm] = useState<ConfirmBase | null>(null)
  const [walletConfirmError, setWalletConfirmError] = useState<string | null>(
    null,
  )

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const confirmMutation = useMutation({
    ...trpc.orders.confirm.mutationOptions(),
    onSuccess: (order) => {
      setPendingConfirm(null)
      setWalletConfirmError(null)
      if (
        typeof window !== 'undefined' &&
        order.swapLegs.some((l) => l.correlationId) &&
        order.swapLegs[0]?.depositType === 'INTENTS'
      ) {
        sessionStorage.setItem(`basket:autoDeposit:${order.id}`, '1')
      }
      navigate({ to: '/orders/$id', params: { id: order.id } })
    },
  })

  const resetPreviewMutation = previewMutation.reset

  useEffect(() => {
    setFundingTokenId('')
    setSpendAmount(defaultSpendAmount)
    setSlippageBps(String(defaultSlippageBps))
    setPendingConfirm(null)
    setWalletConfirmError(null)
    resetPreviewMutation()
  }, [basketId, defaultSlippageBps, defaultSpendAmount, resetPreviewMutation])

  const preferredFundingTokenId = useMemo(() => {
    if (
      defaultFundingTokenId &&
      fundingTokens.some((t) => t.id === defaultFundingTokenId)
    ) {
      return defaultFundingTokenId
    }
    return fundingTokens.at(0)?.id ?? ''
  }, [defaultFundingTokenId, fundingTokens])

  useEffect(() => {
    if (!fundingTokens.length) return
    const selectedExists = fundingTokenId
      ? fundingTokens.some((t) => t.id === fundingTokenId)
      : false
    if (!selectedExists) {
      setFundingTokenId(preferredFundingTokenId)
    }
  }, [fundingTokenId, fundingTokens, preferredFundingTokenId])

  const fundingToken = useMemo(() => {
    return fundingTokens.find((t) => t.id === fundingTokenId) ?? null
  }, [fundingTokenId, fundingTokens])

  useEffect(() => {
    onInputsChange?.({
      fundingTokenId,
      spendAmount,
      slippageBps,
      parsedSlippageBps,
    })
  }, [
    fundingTokenId,
    onInputsChange,
    parsedSlippageBps,
    slippageBps,
    spendAmount,
  ])

  useEffect(() => {
    onPreviewChange?.(previewMutation.data ?? null)
  }, [onPreviewChange, previewMutation.data])

  useEffect(() => {
    if (!pendingConfirm) return
    if (confirmMutation.isPending) return

    const token =
      fundingTokens.find((t) => t.id === pendingConfirm.fundingTokenId) ?? null
    if (!token) return

    const walletState = getWalletStateForToken(token, wallet.statesByChain)
    const payload = buildConfirmPayload(pendingConfirm, token, walletState)
    if (!payload) return

    setPendingConfirm(null)
    setWalletConfirmError(null)
    confirmMutation.mutate(payload)
  }, [
    confirmMutation,
    confirmMutation.isPending,
    confirmMutation.mutate,
    fundingTokens,
    pendingConfirm,
    wallet.statesByChain,
  ])

  const balance = useFundingTokenBalance({ token: fundingToken })

  const requiredWalletType = useMemo(() => {
    if (!fundingToken) return null
    return getTokenRequiredWalletChainType(fundingToken)
    const requiredWalletState = useMemo(() => {
      if (!requiredWalletType) return null
      return wallet.statesByChain[requiredWalletType] ?? null
    }, [requiredWalletType, wallet.statesByChain])
  }, [fundingToken])

  const requiredWalletAddress = useMemo(() => {
    if (!requiredWalletType) return null
    if (requiredWalletType === 'near') return nearAddress ?? null
    if (requiredWalletType === 'evm') return evmAddress ?? null
    return solanaAddress ?? null
    const intents = useIntentsBalances({ walletState: requiredWalletState })

    const intentsMaxSpendAmount = useMemo(() => {
      if (!fundingToken) return null
      if (!intents.intentsAccountId) return null
      const raw = intents.balancesByTokenId[fundingToken.id]
      if (!raw) return '0'
      let balanceBaseUnits = 0n
      try {
        balanceBaseUnits = BigInt(raw)
      } catch {
        balanceBaseUnits = 0n
      }
      return formatBaseUnits(balanceBaseUnits, fundingToken.decimals)
    }, [fundingToken, intents.balancesByTokenId, intents.intentsAccountId])
  }, [evmAddress, nearAddress, requiredWalletType, solanaAddress])

  return (
    <section className="t-panel">
      <h2 className="t-panel-title">PREVIEW</h2>

      <div className="mt-4 grid gap-3 text-t10">
        <label className="flex flex-col gap-1">
          <span className="font-bold">Funding asset</span>
          <div className="flex items-center gap-2">
            {fundingToken?.icon ? (
              <img
                src={fundingToken.icon}
                alt=""
                className="h-5 w-5 rounded-full"
              />
            ) : null}
            <select
              className="t-select"
              value={fundingTokenId}
              onChange={(e) => {
                setFundingTokenId(e.target.value)
                setWalletConfirmError(null)
                setPendingConfirm(null)
              }}
              disabled={fundingTokens.length === 0}
            >
              {fundingTokens.length === 0 ? (
                <option value="">No funding tokens</option>
              ) : (
                fundingTokens.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.symbol} ({getChainLabelFromSlug(t.blockchain)})
                  </option>
                ))
              )}
            </select>
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Spend amount</span>
          <div className="flex gap-2">
            <input
              className="t-input min-w-0 flex-1"
              value={spendAmount}
              onChange={(e) => setSpendAmount(e.target.value)}
              placeholder="e.g. 100"
              inputMode="decimal"
            />
            <button
              type="button"
              disabled={
                !intentsMaxSpendAmount ||
                intents.isLoading ||
                Boolean(intents.errorMessage)
              }
              onClick={() =>
                setSpendAmount(intentsMaxSpendAmount ?? spendAmount)
              }
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              title={
                requiredWalletType
                  ? requiredWalletAddress
                    ? 'Use your full Intents balance'
                    : `Connect your ${getWalletTypeLabel(
                        requiredWalletType,
                      )} wallet to use MAX`
                  : 'Unsupported wallet for this token'
              }
            >
              MAX
            </button>
          </div>

          {requiredWalletType && !requiredWalletAddress ? (
            <div className="text-t9 text-muted">
              Connect your {getWalletTypeLabel(requiredWalletType)} wallet to
              view balances.
            </div>
          ) : requiredWalletAddress ? (
            <div className="space-y-1 text-t9 text-muted">
              {intents.isLoading ? (
                <div>Fetching Intents balance…</div>
              ) : intents.errorMessage ? (
                <div className="text-red-700">Intents balance unavailable</div>
              ) : intentsMaxSpendAmount ? (
                <div>
                  Intents:{' '}
                  <span className="font-mono tabular-nums">
                    {intentsMaxSpendAmount}
                  </span>
                </div>
              ) : null}

              {balance.isLoading ? (
                <div>Fetching wallet balance…</div>
              ) : balance.errorMessage ? (
                <div className="text-red-700">Wallet balance unavailable</div>
              ) : balance.maxSpendAmount ? (
                <div>
                  Wallet:{' '}
                  <span className="font-mono tabular-nums">
                    {balance.maxSpendAmount}
                  </span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-t9 text-muted">
              Select a funding asset to view balance.
            </div>
          )}
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-bold">Slippage (bps)</span>
          <input
            className="t-input"
            value={slippageBps}
            onChange={(e) => setSlippageBps(e.target.value)}
            placeholder="e.g. 50"
            inputMode="numeric"
          />
        </label>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={previewMutation.isPending || !fundingTokenId}
            onClick={() =>
              previewMutation.mutate({
                basketId,
                fundingTokenId,
                spendAmount,
                slippageBps: parsedSlippageBps,
              })
            }
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          >
            Preview
          </button>
          <button
            type="button"
            disabled={
              confirmMutation.isPending || !fundingTokenId || !fundingToken
            }
            onClick={() => {
              if (!fundingToken) return
              const payload = {
                basketId,
                fundingTokenId,
                spendAmount,
                slippageBps: parsedSlippageBps,
              }

              const walletState = getWalletStateForToken(
                fundingToken,
                wallet.statesByChain,
              )
              const full = buildConfirmPayload(
                payload,
                fundingToken,
                walletState,
              )
              if (!full) {
                setPendingConfirm(payload)
                const required = getTokenRequiredWalletChainType(fundingToken)
                setWalletConfirmError(() => {
                  if (!required) {
                    return 'This funding token is not supported for execution.'
                  }
                  const addr = wallet.statesByChain[required]?.address
                  if (!addr) {
                    return `Connect your ${getWalletTypeLabel(
                      required,
                    )} wallet to execute.`
                  }
                  return 'Unable to derive Intents account for this wallet.'
                })
                return
              }

              setPendingConfirm(null)
              setWalletConfirmError(null)
              confirmMutation.mutate(full)
            }}
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            Confirm &amp; Execute
          </button>
        </div>

        {previewMutation.error ? (
          <div className="t-panel text-red-700">
            {previewMutation.error.message}
          </div>
        ) : null}

        {confirmMutation.error ? (
          <div className="t-panel text-red-700">
            {confirmMutation.error.message}
          </div>
        ) : null}

        {walletConfirmError && !confirmMutation.error ? (
          <div className="t-panel text-red-700">{walletConfirmError}</div>
        ) : null}
      </div>
    </section>
  )
}
