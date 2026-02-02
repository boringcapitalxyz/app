import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'

import { BasketDetail } from './BasketDetail'
import { PerformanceChart } from './PerformanceChart'

import type { ChainType } from '@/client/integrations/wallet'
import type { BasketComponent } from '@/shared/domain/types'
import { QuotePreview } from '@/client/features/orders'
import { DepositWidget } from '@/client/features/deposit'
import { useWallet } from '@/client/integrations/wallet'
import {
  evmAddressToIntentsAccountId,
  normalizeEvmAddress,
  solanaAddressToHex,
} from '@/client/integrations/wallet/shared/addressConversion'
import { useTRPC } from '@/client/integrations/trpc/react'
import { formatBaseUnits } from '@/shared/domain/units'
import { getBasketPageCatalogConfig } from '@/server/mocks/catalog'
import {
  formatTokenSymbolWithChain,
  getChainSlugFromAssetId,
} from '@/shared/domain/assetId'

const NEAR_GAS_RESERVE_YOCTO = 50_000_000_000_000_000_000_000n
const ALLOWED_FUNDING_SYMBOLS: ReadonlySet<string> = new Set(['USDC', 'USDT'])

type ChartRange = '1d' | '7d' | '1m' | '3m' | '1y'

function chartRangeFromCompareDays(days: number): ChartRange {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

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

function isAllowedBasketFundingToken(token: { id: string; symbol: string }) {
  if (!ALLOWED_FUNDING_SYMBOLS.has(token.symbol.trim().toUpperCase()))
    return false

  const chainSlug = getChainSlugFromAssetId(token.id)
  if (!chainSlug) return false
  if (chainSlug === 'near' || chainSlug === 'sol') return true
  return EVM_CHAIN_SLUGS.has(chainSlug)
}

function isFundingTokenCompatibleWithWallet(
  token: { id: string },
  walletState: { chainType?: ChainType; address?: string },
): boolean {
  if (!walletState.chainType || !walletState.address) return true

  const chainSlug = getChainSlugFromAssetId(token.id)
  if (!chainSlug) return false

  switch (walletState.chainType) {
    case 'near':
      return chainSlug === 'near'
    case 'solana':
      return chainSlug === 'sol'
    case 'evm':
      return EVM_CHAIN_SLUGS.has(chainSlug)
    default:
      return true
  }
}

function buildConfirmPayload(
  base: ConfirmBase,
  walletState: { chainType?: ChainType; address?: string },
): ConfirmPayload | null {
  const chainType = walletState.chainType
  const address = walletState.address
  if (!chainType || !address) return null

  const chainSlug = getChainSlugFromAssetId(base.fundingTokenId) ?? 'near'
  const isOriginChainToken =
    base.fundingTokenId.startsWith('1cs_v1:') || chainSlug !== 'near'

  if (!isOriginChainToken) {
    if (chainType !== 'near') return null
    return {
      ...base,
      intentsAccountId: address,
      depositType: 'INTENTS',
    }
  }

  if (chainSlug === 'near') {
    if (chainType !== 'near') return null
    return {
      ...base,
      intentsAccountId: address,
      depositType: 'ORIGIN_CHAIN',
      fundingWalletAddress: address,
    }
  }

  if (chainSlug === 'sol') {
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

  if (!EVM_CHAIN_SLUGS.has(chainSlug)) return null
  if (chainType !== 'evm') return null

  const normalized = normalizeEvmAddress(address)
  if (!normalized) return null
  return {
    ...base,
    intentsAccountId: evmAddressToIntentsAccountId(address)!,
    depositType: 'ORIGIN_CHAIN',
    fundingWalletAddress: address,
  }
}

export function BasketPage({ basketId }: { basketId: string }) {
  const navigate = useNavigate()
  const trpc = useTRPC()
  const wallet = useWallet()

  const pageConfig = useMemo(
    () => getBasketPageCatalogConfig(basketId),
    [basketId],
  )

  const [chartRange, setChartRange] = useState<ChartRange>(() =>
    chartRangeFromCompareDays(pageConfig.compareDays),
  )

  useEffect(() => {
    setChartRange(chartRangeFromCompareDays(pageConfig.compareDays))
  }, [pageConfig.compareDays])

  const basketQuery = useQuery(trpc.baskets.get.queryOptions({ id: basketId }))

  const fundingTokens = (basketQuery.data?.fundingTokens ?? [])
    .filter(isAllowedBasketFundingToken)
    .filter((t) => isFundingTokenCompatibleWithWallet(t, wallet.state))
  const firstFundingTokenId = fundingTokens.at(0)?.id

  const [fundingTokenId, setFundingTokenId] = useState<string>('')
  const [spendAmount, setSpendAmount] = useState(pageConfig.defaultSpendAmount)
  const [slippageBps, setSlippageBps] = useState(
    String(pageConfig.defaultSlippageBps),
  )
  const [compareComponents, setCompareComponents] =
    useState<Array<BasketComponent> | null>(null)

  useEffect(() => {
    const next = getBasketPageCatalogConfig(basketId)
    setFundingTokenId('')
    setSpendAmount(next.defaultSpendAmount)
    setSlippageBps(String(next.defaultSlippageBps))
    setCompareComponents(null)
  }, [basketId])

  const compareQuery = useQuery(
    trpc.baskets.compare.queryOptions({
      id: basketId,
      range: chartRange,
    }),
  )

  const preferredFundingTokenId = useMemo<string>(() => {
    if (
      pageConfig.defaultFundingTokenId &&
      fundingTokens.some((t) => t.id === pageConfig.defaultFundingTokenId)
    ) {
      return pageConfig.defaultFundingTokenId
    }
    return firstFundingTokenId ?? ''
  }, [firstFundingTokenId, fundingTokens, pageConfig.defaultFundingTokenId])

  useEffect(() => {
    if (!fundingTokens.length) return
    const selectedExists = fundingTokenId
      ? fundingTokens.some((t) => t.id === fundingTokenId)
      : false
    if (!selectedExists) {
      setFundingTokenId(preferredFundingTokenId)
    }
  }, [fundingTokenId, fundingTokens, preferredFundingTokenId])

  const parsedSlippageBps = useMemo(() => {
    const n = Number(slippageBps)
    if (!Number.isFinite(n)) return pageConfig.defaultSlippageBps
    return Math.max(0, Math.min(2000, Math.trunc(n)))
  }, [pageConfig.defaultSlippageBps, slippageBps])

  const [pendingConfirm, setPendingConfirm] = useState<{
    basketId: string
    fundingTokenId: string
    spendAmount: string
    slippageBps: number
  } | null>(null)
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

  useEffect(() => {
    if (!pendingConfirm) return
    if (confirmMutation.isPending) return
    if (!wallet.state.chainType || !wallet.state.address) return

    const payload = buildConfirmPayload(pendingConfirm, wallet.state)
    if (!payload) {
      setWalletConfirmError('This wallet type is not supported for execution.')
      return
    }

    setPendingConfirm(null)
    setWalletConfirmError(null)
    confirmMutation.mutate(payload)
  }, [
    confirmMutation,
    confirmMutation.isPending,
    confirmMutation.mutate,
    pendingConfirm,
    setWalletConfirmError,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const basket = basketQuery.data?.basket
  const fundingToken = useMemo(
    () => fundingTokens.find((t) => t.id === fundingTokenId),
    [fundingTokenId, fundingTokens],
  )

  const chartBasketPoints = useMemo(() => {
    const data = compareQuery.data
    if (!data) return null

    const componentSeries = data.componentSeries
    const firstSeries = componentSeries.at(0)
    if (!firstSeries) return data.basket

    const weights = compareComponents ?? basket?.components
    if (!weights?.length) return data.basket

    const totalWeightBps = weights.reduce((sum, c) => sum + c.weightBps, 0)
    if (totalWeightBps <= 0) return data.basket

    const weightById = new Map(
      weights.map((c) => [c.assetId, c.weightBps] as const),
    )

    const n = firstSeries.points.length
    if (!componentSeries.every((s) => s.points.length === n)) return data.basket

    const baseById = new Map<string, number>()
    for (const s of componentSeries) {
      const base = s.points[0]?.valueUsd
      if (!Number.isFinite(base) || base <= 0) return data.basket
      baseById.set(s.assetId, base)
    }

    const out: Array<{ t: Date; valueUsd: number }> = []
    for (let i = 0; i < n; i++) {
      const t = firstSeries.points[i].t

      let valueUsd = 0
      for (const s of componentSeries) {
        const w = weightById.get(s.assetId) ?? 0
        if (w <= 0) continue
        const base = baseById.get(s.assetId)
        if (base === undefined) return data.basket
        valueUsd += ((s.points[i].valueUsd / base) * w) / totalWeightBps
      }
      out.push({ t, valueUsd })
    }
    return out
  }, [basket?.components, compareComponents, compareQuery.data])

  const balanceAssetIds = useMemo(() => {
    if (!fundingTokenId) return []
    if (fundingTokenId === 'nep141:wrap.near') return ['near', fundingTokenId]
    return [fundingTokenId]
  }, [fundingTokenId])

  const canQueryNearBalances =
    wallet.state.chainType === 'near' &&
    Boolean(wallet.state.address) &&
    balanceAssetIds.every(
      (id) =>
        id === 'near' || id.startsWith('nep141:') || id.startsWith('nep245:'),
    )

  const balancesQuery = useQuery({
    ...trpc.wallet.getBalances.queryOptions({
      accountId:
        wallet.state.chainType === 'near' ? (wallet.state.address ?? '') : '',
      assetIds: balanceAssetIds,
    }),
    enabled: canQueryNearBalances && balanceAssetIds.length > 0,
    refetchInterval: 20_000,
  })

  const maxSpendAmount = useMemo(() => {
    if (!fundingToken) return null
    if (wallet.state.chainType !== 'near' || !wallet.state.address) return null
    const balances = balancesQuery.data?.balances
    if (!balances) return null

    const tokenBalance = BigInt(balances[fundingToken.id])

    if (fundingToken.id === 'nep141:wrap.near') {
      const nearBalance = BigInt(balances.near)
      const nearAvailable =
        nearBalance > NEAR_GAS_RESERVE_YOCTO
          ? nearBalance - NEAR_GAS_RESERVE_YOCTO
          : 0n
      return formatBaseUnits(
        tokenBalance + nearAvailable,
        fundingToken.decimals,
      )
    }

    return formatBaseUnits(tokenBalance, fundingToken.decimals)
  }, [
    balancesQuery.data?.balances,
    fundingToken,
    wallet.state.address,
    wallet.state.chainType,
  ])

  return (
    <main className="mt-4">
      {basketQuery.isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : basketQuery.error ? (
        <div className="t-panel text-red-700">{basketQuery.error.message}</div>
      ) : !basket ? (
        <div className="text-t10">Not found</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <BasketDetail
              basket={basket}
              onComponentsChange={setCompareComponents}
            />

            {compareQuery.isLoading ? (
              <div className="t-panel text-t10 text-muted">Loading chart…</div>
            ) : compareQuery.error ? (
              <div className="t-panel text-t10 text-red-700">
                {compareQuery.error.message}
              </div>
            ) : compareQuery.data ? (
              <div className="space-y-1">
                {compareQuery.isFetching ? (
                  <div className="text-t9 text-muted">Updating chart…</div>
                ) : null}
                <PerformanceChart
                  range={chartRange}
                  interval={compareQuery.data.interval}
                  onRangeChange={setChartRange}
                  basketLabel={
                    compareComponents ? `${basket.name} (custom)` : basket.name
                  }
                  basketPoints={chartBasketPoints ?? compareQuery.data.basket}
                  benchmarkSeries={compareQuery.data.benchmarks}
                />
              </div>
            ) : (
              <div className="t-panel text-t10 text-muted">No data</div>
            )}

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
                      onChange={(e) => setFundingTokenId(e.target.value)}
                    >
                      {fundingTokens.map((t) => (
                        <option key={t.id} value={t.id}>
                          {formatTokenSymbolWithChain(t)}
                        </option>
                      ))}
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
                        !maxSpendAmount ||
                        balancesQuery.isPending ||
                        Boolean(balancesQuery.error)
                      }
                      onClick={() =>
                        setSpendAmount(maxSpendAmount ?? spendAmount)
                      }
                      className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
                      title={
                        wallet.state.chainType === 'near' &&
                        wallet.state.address
                          ? 'Use your full balance'
                          : 'Connect your wallet to use MAX'
                      }
                    >
                      MAX
                    </button>
                  </div>

                  {wallet.state.chainType === 'near' && wallet.state.address ? (
                    balancesQuery.isPending ? (
                      <div className="text-t9 text-muted">
                        Fetching balance…
                      </div>
                    ) : balancesQuery.error ? (
                      <div className="text-t9 text-red-700">
                        Balance unavailable
                      </div>
                    ) : maxSpendAmount ? (
                      <div className="text-t9 text-muted">
                        {fundingToken?.id === 'nep141:wrap.near'
                          ? 'Available (wNEAR + wrap NEAR): '
                          : 'Available: '}{' '}
                        <span className="font-mono tabular-nums">
                          {maxSpendAmount}
                        </span>
                      </div>
                    ) : null
                  ) : (
                    <div className="text-t9 text-muted">
                      Connect wallet to use MAX.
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
                        basketId: basket.id,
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
                    disabled={confirmMutation.isPending || !fundingTokenId}
                    onClick={() => {
                      const payload = {
                        basketId: basket.id,
                        fundingTokenId,
                        spendAmount,
                        slippageBps: parsedSlippageBps,
                      }

                      const full = buildConfirmPayload(payload, wallet.state)
                      if (!full) {
                        setPendingConfirm(payload)
                        setWalletConfirmError(
                          wallet.state.address
                            ? 'This wallet type is not supported for execution.'
                            : 'Connect your wallet to execute.',
                        )
                        if (!wallet.state.address) {
                          confirmMutation.mutate(payload)
                        }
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
                  <div className="t-panel text-red-700">
                    {walletConfirmError}
                  </div>
                ) : null}
              </div>
            </section>
          </div>

          <div className="space-y-6">
            <DepositWidget
              key={`deposit:${basketId}`}
              prefill={{
                originAssetId: fundingTokenId,
                amount: spendAmount,
                slippageBps: String(parsedSlippageBps),
              }}
            />
            {previewMutation.data ? (
              <QuotePreview preview={previewMutation.data} />
            ) : null}
          </div>
        </div>
      )}
    </main>
  )
}
