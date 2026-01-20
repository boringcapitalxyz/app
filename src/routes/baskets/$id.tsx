import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'

import { BasketDetail } from '@/components/BasketDetail'
import { QuotePreview } from '@/components/QuotePreview'
import { useTRPC } from '@/integrations/trpc/react'
import { useNearWallet } from '@/integrations/near/wallet'

export const Route = createFileRoute('/baskets/$id')({
  component: BasketPage,
  loader: async ({ context, params }) => {
    await context.queryClient.prefetchQuery(
      context.trpc.baskets.get.queryOptions({ id: params.id }),
    )
  },
})

function BasketPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const trpc = useTRPC()
  const near = useNearWallet()

  const basketQuery = useQuery(trpc.baskets.get.queryOptions({ id }))

  const fundingTokens = basketQuery.data?.fundingTokens ?? []
  const defaultFundingTokenId = fundingTokens[0]?.id

  const [fundingTokenId, setFundingTokenId] = useState<string>('')
  const [spendAmount, setSpendAmount] = useState('100')
  const [slippageBps, setSlippageBps] = useState('50')

  useEffect(() => {
    if (!fundingTokenId && defaultFundingTokenId) {
      setFundingTokenId(defaultFundingTokenId)
    }
  }, [defaultFundingTokenId, fundingTokenId])

  const parsedSlippageBps = useMemo(() => {
    const n = Number(slippageBps)
    if (!Number.isFinite(n)) return 50
    return Math.max(0, Math.min(2000, Math.trunc(n)))
  }, [slippageBps])

  const [pendingConfirm, setPendingConfirm] = useState<{
    basketId: string
    fundingTokenId: string
    spendAmount: string
    slippageBps: number
  } | null>(null)

  const previewMutation = useMutation({
    ...trpc.orders.preview.mutationOptions(),
  })

  const confirmMutation = useMutation({
    ...trpc.orders.confirm.mutationOptions(),
    onSuccess: (order) => {
      setPendingConfirm(null)
      if (
        typeof window !== 'undefined' &&
        order.swapLegs.some((l) => l.correlationId)
      ) {
        sessionStorage.setItem(`basket:autoDeposit:${order.id}`, '1')
      }
      navigate({ to: '/orders/$id', params: { id: order.id } })
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes('Connect your NEAR wallet')) {
        near.connect()
      }
    },
  })

  useEffect(() => {
    if (!pendingConfirm) return
    if (!near.accountId) return
    if (confirmMutation.isPending) return

    const payload = { ...pendingConfirm, intentsAccountId: near.accountId }
    setPendingConfirm(null)
    confirmMutation.mutate(payload)
  }, [
    confirmMutation,
    confirmMutation.isPending,
    confirmMutation.mutate,
    near.accountId,
    pendingConfirm,
  ])

  const basket = basketQuery.data?.basket

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      {basketQuery.isLoading ? (
        <div className="text-sm">Loading…</div>
      ) : basketQuery.error ? (
        <div className="border-2 border-black bg-red-100 p-3 text-sm">
          {(basketQuery.error as Error).message}
        </div>
      ) : !basket ? (
        <div className="text-sm">Not found</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-6">
            <BasketDetail basket={basket} />

            <section className="border-2 border-black bg-white p-4 shadow-[4px_4px_0_0_rgba(0,0,0,1)]">
              <h2 className="text-lg font-bold">Preview</h2>

              <div className="mt-4 grid gap-3 text-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-bold">Funding asset</span>
                  <select
                    className="border-2 border-black bg-amber-50 px-3 py-2"
                    value={fundingTokenId}
                    onChange={(e) => setFundingTokenId(e.target.value)}
                  >
                    {fundingTokens.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.symbol} ({t.id})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-bold">Spend amount</span>
                  <input
                    className="border-2 border-black bg-amber-50 px-3 py-2"
                    value={spendAmount}
                    onChange={(e) => setSpendAmount(e.target.value)}
                    placeholder="e.g. 100"
                    inputMode="decimal"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-bold">Slippage (bps)</span>
                  <input
                    className="border-2 border-black bg-amber-50 px-3 py-2"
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
                    className="border-2 border-black bg-amber-200 px-3 py-2 font-bold shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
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

                      if (near.accountId) {
                        confirmMutation.mutate({
                          ...payload,
                          intentsAccountId: near.accountId,
                        })
                        return
                      }

                      setPendingConfirm(payload)
                      confirmMutation.mutate(payload)
                    }}
                    className="border-2 border-black bg-black px-3 py-2 font-bold text-amber-50 shadow-[2px_2px_0_0_rgba(0,0,0,1)] hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Confirm &amp; Execute
                  </button>
                </div>

                {previewMutation.error ? (
                  <div className="border-2 border-black bg-red-100 p-3 text-sm">
                    {(previewMutation.error as Error).message}
                  </div>
                ) : null}

                {confirmMutation.error ? (
                  <div className="border-2 border-black bg-red-100 p-3 text-sm">
                    {(confirmMutation.error as Error).message}
                  </div>
                ) : null}
              </div>
            </section>
          </div>

          <div className="space-y-6">
            {previewMutation.data ? (
              <QuotePreview preview={previewMutation.data} />
            ) : null}
          </div>
        </div>
      )}
    </main>
  )
}
