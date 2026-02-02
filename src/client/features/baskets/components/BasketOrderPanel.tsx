import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'

import type { QuotePreview } from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import { useIntentsTokenBalance } from '@/client/features/portfolio'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { decimalToBaseUnits, formatBaseUnits } from '@/shared/domain/units'

import { useFundingTokenBalance } from '@/client/features/baskets/hooks/useFundingTokenBalance'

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

function isValidSpendAmount(raw: string): boolean {
  const value = raw.trim()
  if (!value) return false
  if (!/^\d+(\.\d+)?$/.test(value)) return false
  return Number(value) > 0
}

export function BasketOrderPanel({
  basketId,
  defaultFundingTokenId,
  defaultSpendAmount,
  defaultSlippageBps,
  onOpenDeposit,
  onOpenConfirm,
}: {
  basketId: string
  defaultFundingTokenId?: string
  defaultSpendAmount: string
  defaultSlippageBps: number
  onOpenDeposit: (prefill: { originAssetId?: string; amount?: string }) => void
  onOpenConfirm: (args: {
    preview: QuotePreview
    fundingToken: DepositToken
    inputs: {
      basketId: string
      fundingTokenId: string
      spendAmount: string
      slippageBps: number
      intentsAccountId: string
      signerChainType: SupportedFundingWalletType
      signerAddress: string
    }
  }) => void
}) {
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

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  useEffect(() => {
    setFundingTokenId('')
    setSpendAmount(defaultSpendAmount)
    setSlippageBps(String(defaultSlippageBps))
    previewMutation.reset()
  }, [basketId, defaultSlippageBps, defaultSpendAmount, previewMutation.reset])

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
    if (!selectedExists) setFundingTokenId(preferredFundingTokenId)
  }, [fundingTokenId, fundingTokens, preferredFundingTokenId])

  const fundingToken = useMemo(() => {
    return fundingTokens.find((t) => t.id === fundingTokenId) ?? null
  }, [fundingTokenId, fundingTokens])

  const balance = useFundingTokenBalance({ token: fundingToken })

  const requiredWalletType = useMemo(() => {
    if (!fundingToken) return null
    return getTokenRequiredWalletChainType(fundingToken)
  }, [fundingToken])

  const requiredWalletState = useMemo(() => {
    if (!requiredWalletType) return null
    return wallet.statesByChain[requiredWalletType] ?? null
  }, [requiredWalletType, wallet.statesByChain])

  const requiredWalletAddress = useMemo(() => {
    if (!requiredWalletType) return null
    if (requiredWalletType === 'near') return nearAddress ?? null
    if (requiredWalletType === 'evm') return evmAddress ?? null
    return solanaAddress ?? null
  }, [evmAddress, nearAddress, requiredWalletType, solanaAddress])

  const intents = useIntentsTokenBalance({
    walletState: requiredWalletState,
    tokenId: fundingToken?.id ?? null,
  })

  const isSupportedExecutionWallet = requiredWalletType
    ? requiredWalletType === 'evm' || requiredWalletType === 'solana'
    : false

  const intentsBalanceBaseUnits = useMemo(() => {
    if (!fundingToken) return null
    if (!intents.intentsAccountId) return null
    if (intents.isLoading || intents.errorMessage) return null

    const raw = intents.balance
    if (!raw) return 0n

    try {
      return BigInt(raw)
    } catch {
      return 0n
    }
  }, [
    fundingToken,
    intents.balance,
    intents.errorMessage,
    intents.intentsAccountId,
    intents.isLoading,
  ])

  const intentsMaxSpendAmount = useMemo(() => {
    if (!fundingToken) return null
    if (intentsBalanceBaseUnits === null) return null
    return formatBaseUnits(intentsBalanceBaseUnits, fundingToken.decimals)
  }, [fundingToken, intentsBalanceBaseUnits])

  const spendAmountBaseUnits = useMemo(() => {
    if (!fundingToken) return null
    if (!isValidSpendAmount(spendAmount)) return null
    try {
      return decimalToBaseUnits(spendAmount, fundingToken.decimals)
    } catch {
      return null
    }
  }, [fundingToken, spendAmount])

  const missingIntentsBalanceBaseUnits = useMemo(() => {
    if (spendAmountBaseUnits === null) return null
    if (intentsBalanceBaseUnits === null) return null
    return spendAmountBaseUnits > intentsBalanceBaseUnits
      ? spendAmountBaseUnits - intentsBalanceBaseUnits
      : 0n
  }, [intentsBalanceBaseUnits, spendAmountBaseUnits])

  const missingIntentsBalanceFormatted = useMemo(() => {
    if (!fundingToken) return null
    if (missingIntentsBalanceBaseUnits === null) return null
    if (missingIntentsBalanceBaseUnits <= 0n) return null
    return formatBaseUnits(
      missingIntentsBalanceBaseUnits,
      fundingToken.decimals,
    )
  }, [fundingToken, missingIntentsBalanceBaseUnits])

  const suggestedDepositAmount = useMemo(() => {
    if (!fundingToken) return null
    if (!spendAmount || !isValidSpendAmount(spendAmount)) return null
    if (!intents.intentsAccountId) return spendAmount
    if (missingIntentsBalanceBaseUnits === null) return spendAmount
    if (missingIntentsBalanceBaseUnits <= 0n) return spendAmount
    return formatBaseUnits(
      missingIntentsBalanceBaseUnits,
      fundingToken.decimals,
    )
  }, [
    fundingToken,
    intents.intentsAccountId,
    missingIntentsBalanceBaseUnits,
    spendAmount,
  ])

  const canReview =
    Boolean(fundingToken) &&
    Boolean(fundingTokenId) &&
    Boolean(requiredWalletType) &&
    Boolean(requiredWalletAddress) &&
    Boolean(intents.intentsAccountId) &&
    Boolean(intentsBalanceBaseUnits !== null) &&
    isSupportedExecutionWallet &&
    isValidSpendAmount(spendAmount) &&
    missingIntentsBalanceBaseUnits === 0n

  return (
    <section className="t-panel">
      <h2 className="t-panel-title">ORDER</h2>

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
                previewMutation.reset()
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
                <div className="flex items-center justify-between gap-3">
                  <div>
                    Intents:{' '}
                    <span className="font-mono tabular-nums">
                      {intentsMaxSpendAmount}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="t-btn"
                    onClick={() => void intents.refetch()}
                    disabled={intents.isLoading}
                  >
                    Refresh
                  </button>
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

        {missingIntentsBalanceFormatted ? (
          <div className="t-panel">
            Deposit at least{' '}
            <span className="font-mono tabular-nums">
              {missingIntentsBalanceFormatted}
            </span>{' '}
            {fundingToken?.symbol ?? ''} into your Intents account to execute.
          </div>
        ) : null}

        <details className="border border-ink bg-paper p-2 text-t10">
          <summary className="cursor-pointer select-none font-bold">
            Advanced
          </summary>
          <div className="mt-3 grid gap-3">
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
          </div>
        </details>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={!fundingTokenId}
            onClick={() =>
              onOpenDeposit({
                originAssetId: fundingTokenId,
                amount: suggestedDepositAmount ?? spendAmount,
              })
            }
            className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
          >
            Deposit
          </button>

          <button
            type="button"
            disabled={!canReview || previewMutation.isPending}
            onClick={() => {
              if (!fundingToken) return
              if (!requiredWalletType) return
              if (!requiredWalletAddress) return
              if (!intents.intentsAccountId) return

              previewMutation.mutate(
                {
                  basketId,
                  fundingTokenId,
                  spendAmount,
                  slippageBps: parsedSlippageBps,
                  intentsAccountId: intents.intentsAccountId,
                  depositType: 'INTENTS',
                },
                {
                  onSuccess: (preview) => {
                    onOpenConfirm({
                      preview,
                      fundingToken,
                      inputs: {
                        basketId,
                        fundingTokenId,
                        spendAmount,
                        slippageBps: parsedSlippageBps,
                        intentsAccountId: intents.intentsAccountId!,
                        signerChainType: requiredWalletType,
                        signerAddress: requiredWalletAddress,
                      },
                    })
                  },
                },
              )
            }}
            className="t-btn t-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {previewMutation.isPending ? 'Reviewing…' : 'Review'}
          </button>
        </div>

        {previewMutation.error ? (
          <div className="t-panel text-red-700">
            {previewMutation.error.message}
          </div>
        ) : null}

        {!fundingToken ? (
          <div className="text-t9 text-muted">
            Select a funding asset to continue.
          </div>
        ) : !requiredWalletType ? (
          <div className="t-panel text-red-700">
            This funding token is not supported.
          </div>
        ) : !isSupportedExecutionWallet ? (
          <div className="t-panel text-red-700">
            Execution is currently supported only for EVM and Solana wallets.
          </div>
        ) : !requiredWalletAddress ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(requiredWalletType)} wallet to
            review.
          </div>
        ) : !isValidSpendAmount(spendAmount) ? (
          <div className="t-panel text-red-700">
            Enter a valid spend amount.
          </div>
        ) : !intents.intentsAccountId ? (
          <div className="t-panel text-red-700">
            Connect your {getWalletTypeLabel(requiredWalletType)} wallet to
            review.
          </div>
        ) : missingIntentsBalanceFormatted ? (
          <div className="t-panel text-red-700">
            Deposit {missingIntentsBalanceFormatted} {fundingToken.symbol} to
            your Intents account before reviewing.
          </div>
        ) : null}
      </div>
    </section>
  )
}
