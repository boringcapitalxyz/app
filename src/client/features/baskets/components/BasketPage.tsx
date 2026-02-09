import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { base64 } from '@scure/base'

import { BasketDetail } from './BasketDetail'
import { PerformanceChart } from './PerformanceChart'

import type {
  BasketComponent,
  Order,
  QuotePreview as QuotePreviewType,
} from '@/shared/domain/types'
import type { DepositToken } from '@/client/features/deposit'
import type { ChainType } from '@/client/integrations/wallet'
import { DepositWidget } from '@/client/features/deposit'
import { BasketOrderPanel, QuotePreview } from '@/client/features/orders'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { Modal } from '@/client/ui/components/Modal'

type ChartRange = '1d' | '7d' | '1m' | '3m' | '1y'

function chartRangeFromCompareDays(days: number): ChartRange {
  if (days <= 1) return '1d'
  if (days <= 7) return '7d'
  if (days <= 30) return '1m'
  if (days <= 90) return '3m'
  return '1y'
}

type ConfirmState = {
  preview: QuotePreviewType
  fundingToken: DepositToken
  inputs: {
    basketId: string
    spendAmount: string
    slippageBps: number
    signerChainType: ChainType
    signerAddress: string
    funding:
      | { mode: 'SINGLE'; fundingTokenId: string }
      | {
          mode: 'MULTI'
          allocations: Array<{ fundingTokenId: string; amountBase: string }>
        }
  }
  order?: Order
  signingRequests?: Array<{
    legIndex: number
    messageType: 'ERC191' | 'SOLANA' | 'NEP413' | 'WEBAUTHN'
    message: string
    recipient?: string
    nonce?: string
    challenge?: string
    payload?: string
  }>
}

export function BasketPage({ basketId }: { basketId: string }) {
  const trpc = useTRPC()
  const wallet = useWallet()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const basketQuery = useQuery(trpc.baskets.get.queryOptions({ id: basketId }))
  const pageConfig = basketQuery.data?.pageConfig

  const [chartRange, setChartRange] = useState<ChartRange>(() =>
    chartRangeFromCompareDays(pageConfig?.compareDays ?? 365),
  )

  useEffect(() => {
    const compareDays = pageConfig?.compareDays ?? 365
    setChartRange(chartRangeFromCompareDays(compareDays))
  }, [pageConfig?.compareDays])

  const [depositPrefill, setDepositPrefill] = useState<{
    originAssetId?: string
    amount?: string
  } | null>(null)

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [executeError, setExecuteError] = useState<string | null>(null)

  const [compareComponents, setCompareComponents] =
    useState<Array<BasketComponent> | null>(null)

  useEffect(() => {
    setCompareComponents(null)
    setDepositPrefill(null)
    setConfirmState(null)
    setExecuteError(null)
  }, [basketId])

  const compareQuery = useQuery(
    trpc.baskets.compare.queryOptions({
      id: basketId,
      range: chartRange,
    }),
  )

  const basket = basketQuery.data?.basket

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

  const confirmMutation = useMutation({
    ...trpc.orders.confirm.mutationOptions(),
  })

  const publishMutation = useMutation({
    ...trpc.intents.publishSignedIntents.mutationOptions(),
  })

  const executeFromConfirm = useCallback(async () => {
    const state = confirmState
    if (!state) return

    setExecuteError(null)

    if (
      state.inputs.signerChainType !== 'evm' &&
      state.inputs.signerChainType !== 'solana' &&
      state.inputs.signerChainType !== 'near' &&
      state.inputs.signerChainType !== 'webauthn'
    ) {
      setExecuteError(
        'Execution is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
      )
      return
    }

    const connectedAddress =
      wallet.statesByChain[state.inputs.signerChainType]?.address ?? null
    if (!connectedAddress) {
      setExecuteError('Connect your wallet to execute.')
      return
    }

    const normalizedConnected =
      state.inputs.signerChainType === 'solana' ||
      state.inputs.signerChainType === 'webauthn'
        ? connectedAddress
        : connectedAddress.toLowerCase()
    const normalizedExpected =
      state.inputs.signerChainType === 'solana' ||
      state.inputs.signerChainType === 'webauthn'
        ? state.inputs.signerAddress
        : state.inputs.signerAddress.toLowerCase()

    if (normalizedConnected !== normalizedExpected) {
      setExecuteError('Connected wallet changed. Please review again.')
      return
    }

    const userAddress = connectedAddress
    const userChainType = state.inputs.signerChainType

    try {
      const confirmResult =
        state.order && state.signingRequests
          ? { order: state.order, signingRequests: state.signingRequests }
          : await confirmMutation.mutateAsync({
              basketId: state.inputs.basketId,
              funding: state.inputs.funding,
              spendAmount: state.inputs.spendAmount,
              slippageBps: state.inputs.slippageBps,
              userAddress,
              userChainType,
            })

      if (!state.order || !state.signingRequests) {
        setConfirmState((prev) =>
          prev
            ? {
                ...prev,
                order: confirmResult.order,
                signingRequests: confirmResult.signingRequests,
              }
            : prev,
        )
      }

      const pollStatusQuery = trpc.orders.pollStatus.queryOptions({
        orderId: confirmResult.order.id,
      })
      queryClient.setQueryData<Order>(
        pollStatusQuery.queryKey,
        confirmResult.order,
      )

      const signedMessages: Array<
        | { messageType: 'ERC191'; message: string; signature: string }
        | { messageType: 'SOLANA'; message: string; signature: string }
        | {
            messageType: 'NEP413'
            message: string
            recipient: string
            nonce: string
            publicKey: string
            signature: string
          }
        | {
            messageType: 'WEBAUTHN'
            payload: string
            signature: {
              signature: string
              clientDataJSON: string
              authenticatorData: string
            }
          }
      > = []
      for (const req of confirmResult.signingRequests) {
        switch (req.messageType) {
          case 'ERC191': {
            const res = await wallet.signMessage({
              chainType: 'evm',
              message: req.message,
            })
            if (res.chainType !== 'evm') {
              throw new Error('EVM wallet signing failed.')
            }
            signedMessages.push({
              messageType: 'ERC191' as const,
              message: req.message,
              signature: res.signature,
            })
            break
          }

          case 'NEP413': {
            if (!req.recipient || !req.nonce) {
              throw new Error('Invalid NEP413 signing request.')
            }

            const nonceBytes = base64.decode(req.nonce)
            const res = await wallet.signMessage({
              chainType: 'near',
              message: req.message,
              recipient: req.recipient,
              nonce: nonceBytes,
            })
            if (res.chainType !== 'near') {
              throw new Error('NEAR wallet signing failed.')
            }

            signedMessages.push({
              messageType: 'NEP413' as const,
              message: req.message,
              recipient: req.recipient,
              nonce: req.nonce,
              publicKey: res.publicKey,
              signature: res.signature,
            })
            break
          }

          case 'SOLANA': {
            const messageBytes = base64.decode(req.message)
            const res = await wallet.signMessage({
              chainType: 'solana',
              message: messageBytes,
            })
            if (res.chainType !== 'solana') {
              throw new Error('Solana wallet signing failed.')
            }
            signedMessages.push({
              messageType: 'SOLANA' as const,
              message: req.message,
              signature: base64.encode(res.signature),
            })
            break
          }

          case 'WEBAUTHN': {
            if (!req.challenge || !req.payload) {
              throw new Error('Invalid WebAuthn signing request.')
            }

            const challengeBytes = base64.decode(req.challenge)
            const res = await wallet.signMessage({
              chainType: 'webauthn',
              challenge: challengeBytes,
            })
            if (res.chainType !== 'webauthn') {
              throw new Error('Passkey signing failed.')
            }

            signedMessages.push({
              messageType: 'WEBAUTHN' as const,
              payload: req.payload,
              signature: {
                signature: base64.encode(res.signature.signature),
                clientDataJSON: base64.encode(res.signature.clientDataJSON),
                authenticatorData: base64.encode(
                  res.signature.authenticatorData,
                ),
              },
            })
            break
          }
        }
      }

      await publishMutation.mutateAsync({
        user: { userAddress, userChainType },
        signedMessages,
        quoteHashes: [],
      })

      void queryClient.invalidateQueries({ queryKey: pollStatusQuery.queryKey })
      void queryClient.prefetchQuery(pollStatusQuery).catch(() => undefined)

      setConfirmState(null)
      navigate({ to: '/orders/$id', params: { id: confirmResult.order.id } })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setExecuteError(msg)
    }
  }, [
    confirmMutation,
    confirmState,
    navigate,
    publishMutation,
    queryClient,
    trpc,
    wallet,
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
        <>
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

            <BasketOrderPanel
              basketId={basket.id}
              defaultFundingTokenId={pageConfig?.defaultFundingTokenId}
              defaultSpendAmount={pageConfig?.defaultSpendAmount ?? '0'}
              defaultSlippageBps={pageConfig?.defaultSlippageBps ?? 50}
              onOpenDeposit={(prefill) => setDepositPrefill(prefill)}
              onOpenConfirm={(next) => {
                setExecuteError(null)
                setConfirmState(next)
              }}
            />
          </div>

          {depositPrefill ? (
            <DepositWidget
              key={`deposit:${depositPrefill.originAssetId ?? ''}:${depositPrefill.amount ?? ''}`}
              isOpen
              onClose={() => setDepositPrefill(null)}
              prefill={depositPrefill}
            />
          ) : null}

          <Modal
            isOpen={Boolean(confirmState)}
            title="Confirm order"
            onClose={() => setConfirmState(null)}
            maxWidthClassName="max-w-2xl"
          >
            {confirmState ? (
              <div className="space-y-4">
                <QuotePreview preview={confirmState.preview} />

                <button
                  type="button"
                  className="t-btn t-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={
                    confirmMutation.isPending || publishMutation.isPending
                  }
                  onClick={() => void executeFromConfirm()}
                >
                  {confirmMutation.isPending || publishMutation.isPending
                    ? 'Confirming…'
                    : confirmState.order
                      ? 'Retry publish'
                      : 'Confirm'}
                </button>

                {executeError ? (
                  <div className="t-panel text-red-700">{executeError}</div>
                ) : null}
              </div>
            ) : null}
          </Modal>
        </>
      )}
    </main>
  )
}
