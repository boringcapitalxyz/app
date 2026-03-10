import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import {
  buildInvestmentAssetPerformanceRows,
  sliceComparisonToOpenCloseWindow,
} from '../lib/investmentPerformance'

import { isTerminalOrderStatus } from '@/client/features/orders/lib/orderStatus'
import { normalizeAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

function parseFiniteDecimal(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return null
  return parsed
}

function isOrderNotFoundError(err: unknown): boolean {
  if (!err) return false
  const appError = normalizeAppError(err)
  return (
    appError.machine.domain === 'ORDER' &&
    appError.machine.reason === 'NOT_FOUND'
  )
}

function normalizeAccountId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  return trimmed.toLowerCase()
}

export function useInvestmentPageData(args: { investmentId: string }) {
  const trpc = useTRPC()
  const wallet = useWallet()

  const viewerIntentsAccountId = useMemo(
    () =>
      deriveIntentsUserId({
        chainType: wallet.state.chainType,
        address: wallet.state.address,
      }),
    [wallet.state.address, wallet.state.chainType],
  )

  const investmentQuery = useQuery({
    ...trpc.portfolio.getInvestmentPage.queryOptions({
      investmentId: args.investmentId,
    }),
    refetchInterval: 60_000,
  })

  const isNowQuoteEnabled = useMemo(() => {
    const data = investmentQuery.data
    if (!data) return false
    if (data.investment.status !== 'RUNNING') return false
    if (data.activeOrder) return false
    return data.openOrder?.status === 'SUCCESS'
  }, [investmentQuery.data])

  const nowQuoteQuery = useQuery({
    ...trpc.portfolio.getInvestmentNowQuote.queryOptions({
      investmentId: args.investmentId,
    }),
    enabled: isNowQuoteEnabled,
    refetchInterval: 60_000,
  })
  const liveNowQuote = isNowQuoteEnabled ? nowQuoteQuery.data : null

  const activeOrderId = investmentQuery.data?.activeOrder?.id ?? null
  const activeOrderStatusQuery = useQuery({
    ...trpc.orders.getPersistedSnapshot.queryOptions({
      orderId: activeOrderId ?? 'missing',
    }),
    enabled: Boolean(activeOrderId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && isTerminalOrderStatus(status) ? false : 2_000
    },
  })

  const data = investmentQuery.data ?? null
  const runningOrder = data?.openOrder ?? null
  const lifecycle = data?.lifecycle ?? null

  const activeOrderStatus = activeOrderStatusQuery.data?.status ?? null
  const shouldShowActiveOrderBanner = Boolean(
    activeOrderId &&
    activeOrderStatus &&
    !isTerminalOrderStatus(activeOrderStatus),
  )
  const shouldShowActiveOrderVerificationError = Boolean(
    activeOrderId &&
    activeOrderStatusQuery.error &&
    !isOrderNotFoundError(activeOrderStatusQuery.error),
  )

  const isInvestmentOwner = useMemo(() => {
    const investmentOwnerAccountId = normalizeAccountId(
      data?.investment.intentsAccountId,
    )
    const viewerAccountId = normalizeAccountId(viewerIntentsAccountId)
    if (!investmentOwnerAccountId || !viewerAccountId) return false
    return investmentOwnerAccountId === viewerAccountId
  }, [data?.investment.intentsAccountId, viewerIntentsAccountId])

  const closeQuoteLegs = useMemo(() => {
    if (!data) return []
    if (data.investment.status === 'CLOSED') {
      return data.closeOrder?.quote.legs ?? []
    }
    if (data.investment.status === 'RUNNING') {
      return liveNowQuote?.quotePreview.legs ?? []
    }
    return []
  }, [
    data,
    data?.closeOrder?.quote.legs,
    data?.investment.status,
    liveNowQuote?.quotePreview.legs,
  ])

  const sliced = useMemo(() => {
    if (!data || !runningOrder || !lifecycle) return null
    return sliceComparisonToOpenCloseWindow({
      comparison: data.comparison ?? null,
      performanceStartAt: lifecycle.openAt,
      performanceEndAt: lifecycle.closeAt ?? null,
      orderCreatedAt: runningOrder.createdAt,
    })
  }, [data, lifecycle, runningOrder])

  const assetRows = useMemo(() => {
    if (!data || !runningOrder) return []
    return buildInvestmentAssetPerformanceRows({
      legs: runningOrder.quote.legs,
      swapLegs: runningOrder.swapLegs,
      closeQuoteLegs,
      fallbackComponents: data.bucket.components,
      currentHoldings: data.currentHoldings,
      skippedLegs: liveNowQuote?.skippedLegs ?? [],
    })
  }, [
    closeQuoteLegs,
    data,
    liveNowQuote?.skippedLegs,
    runningOrder,
  ])

  const canCopyBucket =
    data?.investment.status === 'OPEN' || data?.investment.status === 'RUNNING'
  const canCloseInvestment = canCopyBucket && isInvestmentOwner
  const canRebalanceInvestment =
    data?.investment.status === 'RUNNING' &&
    isInvestmentOwner &&
    Boolean(data.investment.openOrderId) &&
    !data.activeOrder

  const relativeChange = (parseFiniteDecimal(data?.pnlPct) ?? 0) / 100
  const headerCloseLabel: 'CLOSE' | 'NOW' = lifecycle?.closeAt ? 'CLOSE' : 'NOW'

  return {
    investmentQuery,
    nowQuoteQuery,
    activeOrderStatusQuery,
    data,
    activeOrderId,
    shouldShowActiveOrderBanner,
    shouldShowActiveOrderVerificationError,
    runningOrder,
    lifecycle,
    isInvestmentOwner,
    assetRows,
    sliced,
    canCopyBucket,
    canCloseInvestment,
    canRebalanceInvestment,
    relativeChange,
    headerCloseLabel,
  }
}
