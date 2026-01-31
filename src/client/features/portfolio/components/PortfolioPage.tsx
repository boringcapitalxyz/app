import { useQuery } from '@tanstack/react-query'

import { useIntentsBalances } from '../hooks/useIntentsBalances'
import { PnLDashboard } from './PnLDashboard'

import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'
import { formatBaseUnits } from '@/shared/domain/units'

function trimFractionDigits(raw: string, maxFractionDigits: number): string {
  const [whole, frac] = raw.split('.')
  if (!frac) return raw
  const trimmed = frac.slice(0, Math.max(0, maxFractionDigits))
  return trimmed.length ? `${whole}.${trimmed}` : whole
}

export function PortfolioPage() {
  const trpc = useTRPC()
  const wallet = useWallet()
  const intents = useIntentsBalances()

  const holdingsQuery = useQuery(trpc.portfolio.getHoldings.queryOptions())
  const pnlQuery = useQuery(trpc.portfolio.getPnL.queryOptions())
  const benchmarksQuery = useQuery(trpc.portfolio.getBenchmarks.queryOptions())
  const basketPnlQuery = useQuery({
    ...trpc.portfolio.getBasketPnL.queryOptions({
      intentsAccountId: intents.intentsAccountId ?? 'missing',
    }),
    enabled: Boolean(intents.intentsAccountId),
  })

  const isLoading =
    holdingsQuery.isLoading ||
    pnlQuery.isLoading ||
    benchmarksQuery.isLoading ||
    basketPnlQuery.isLoading
  const error =
    holdingsQuery.error ||
    pnlQuery.error ||
    benchmarksQuery.error ||
    basketPnlQuery.error

  const hasActiveWallet = Boolean(
    wallet.state.address && wallet.state.chainType,
  )
  const isSupportedActiveWallet =
    wallet.state.chainType === 'near' ||
    wallet.state.chainType === 'evm' ||
    wallet.state.chainType === 'solana'

  const tokenRows = intents.tokens.map((token) => {
    const raw = intents.balancesByTokenId[token.id] ?? '0'
    let balance = 0n
    try {
      balance = BigInt(raw)
    } catch {
      balance = 0n
    }

    const formatted = trimFractionDigits(
      formatBaseUnits(balance, token.decimals),
      6,
    )

    return { token, balance, formatted }
  })

  const nonZeroRows = tokenRows.filter((t) => t.balance > 0n)
  const zeroRows = tokenRows.filter((t) => t.balance === 0n)

  return (
    <main className="mt-4 space-y-6">
      <section className="t-panel">
        <div className="flex items-start justify-between gap-3">
          <h2 className="t-panel-title">INTENTS BALANCES</h2>
          {hasActiveWallet && isSupportedActiveWallet ? (
            <button
              type="button"
              className="t-btn"
              disabled={intents.isLoading}
              onClick={() => void intents.refetch()}
            >
              REFRESH
            </button>
          ) : null}
        </div>

        {!hasActiveWallet ? (
          <div className="mt-3 text-t10 text-muted">
            Connect your wallet to view Intents balances.
          </div>
        ) : !isSupportedActiveWallet ? (
          <div className="mt-3 text-t10 text-muted">
            Intents balance view is supported for NEAR/EVM/Solana wallets only.
          </div>
        ) : !intents.intentsAccountId ? (
          <div className="mt-3 text-t10 text-muted">
            Unable to derive Intents account ID for the connected wallet.
          </div>
        ) : intents.errorMessage ? (
          <div className="mt-3 t-panel text-red-700">
            {intents.errorMessage}
          </div>
        ) : intents.isLoading ? (
          <div className="mt-3 text-t10 text-muted">Loading…</div>
        ) : (
          <div className="mt-3 space-y-3 text-t10">
            <div className="flex items-start justify-between gap-3">
              <span className="font-bold">Intents account</span>
              <span className="min-w-0 truncate font-mono">
                {intents.intentsAccountId}
              </span>
            </div>

            {nonZeroRows.length === 0 ? (
              <div className="text-t10 text-muted">No non-zero balances.</div>
            ) : (
              <div className="space-y-2">
                {nonZeroRows.map(({ token, formatted }) => (
                  <div
                    key={token.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      {token.icon ? (
                        <img
                          src={token.icon}
                          alt=""
                          className="h-4 w-4 rounded-full"
                        />
                      ) : null}
                      <span className="truncate font-bold">
                        {token.symbol} (
                        {getChainLabelFromSlug(token.blockchain)})
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatted}</span>
                  </div>
                ))}
              </div>
            )}

            {zeroRows.length > 0 ? (
              <details className="border border-ink bg-paper p-2">
                <summary className="cursor-pointer select-none font-bold text-t10">
                  Show zero balances ({zeroRows.length})
                </summary>
                <div className="mt-3 space-y-2">
                  {zeroRows.map(({ token, formatted }) => (
                    <div
                      key={token.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        {token.icon ? (
                          <img
                            src={token.icon}
                            alt=""
                            className="h-4 w-4 rounded-full"
                          />
                        ) : null}
                        <span className="truncate">
                          {token.symbol} (
                          {getChainLabelFromSlug(token.blockchain)})
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {formatted}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}

            {intents.errors.length > 0 ? (
              <details className="border border-ink bg-paper p-2 text-t9 text-muted">
                <summary className="cursor-pointer select-none font-bold">
                  Some balances failed to load ({intents.errors.length})
                </summary>
                <ul className="mt-3 list-disc space-y-1 pl-5">
                  {intents.errors.map((e) => (
                    <li key={e.tokenId} className="break-all">
                      {e.tokenId}: {e.message}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </section>

      {isLoading ? (
        <div className="text-t10">Loading…</div>
      ) : error ? (
        <div className="t-panel text-red-700">{error.message}</div>
      ) : holdingsQuery.data && pnlQuery.data && benchmarksQuery.data ? (
        <PnLDashboard
          holdings={holdingsQuery.data}
          pnl={pnlQuery.data}
          benchmarks={benchmarksQuery.data}
          basketPnl={basketPnlQuery.data ?? []}
          intentsAccountId={intents.intentsAccountId}
        />
      ) : (
        <div className="text-t10">No data</div>
      )}
    </main>
  )
}
