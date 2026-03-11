import { useMemo, useState } from 'react'

import { IntentsBalanceWithdrawModal } from './IntentsBalanceWithdrawModal'

import type { DepositToken } from '@/client/features/deposit'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { Identifier } from '@/client/ui/components/Identifier'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'
import { formatBaseUnits } from '@/shared/domain/units'
import { formatUsd } from '@/shared/format'

type IntentsBalancesState = {
  intentsAccountId: string | null
  tokens: Array<DepositToken>
  balancesByTokenId: Record<string, string>
  errors: Array<{ tokenId: string; error: PresentedAppError }>
  isLoading: boolean
  error: PresentedAppError | null
  errorMessage: string | null
  refetch: () => Promise<void>
}

type TokenBalanceRow = {
  token: DepositToken
  chain: string
  chainAbbr: string
  chainIconSrc: string | null
  balanceBase: bigint
  usdValue: number | null
  balanceRaw: string
  formattedUsd: string | null
}

export function IntentsBalancesSection({
  intents,
}: {
  intents: IntentsBalancesState
}) {
  const wallet = useWallet()
  const [withdrawSelection, setWithdrawSelection] = useState<{
    token: DepositToken
    balanceBase: bigint
  } | null>(null)

  const hasActiveWallet = Boolean(
    wallet.state.address && wallet.state.chainType,
  )
  const isSupportedActiveWallet =
    wallet.state.chainType === 'near' ||
    wallet.state.chainType === 'evm' ||
    wallet.state.chainType === 'solana' ||
    wallet.state.chainType === 'webauthn'

  const groupedNonZeroBalances = useMemo(() => {
    const tokenRows: Array<TokenBalanceRow> = intents.tokens.map((token) => {
      const raw = intents.balancesByTokenId[token.id] ?? '0'
      let balance = 0n
      try {
        balance = BigInt(raw)
      } catch {
        balance = 0n
      }

      const quantityRaw = formatBaseUnits(balance, token.decimals)

      let usdValue: number | null = null
      let formattedUsd: string | null = null
      if (
        typeof token.priceUsd === 'number' &&
        Number.isFinite(token.priceUsd) &&
        token.priceUsd > 0
      ) {
        const quantity = Number(quantityRaw)
        const usd = quantity * token.priceUsd
        if (Number.isFinite(quantity) && Number.isFinite(usd)) {
          usdValue = usd
          formattedUsd = formatUsd(usd)
        }
      }

      const chain = token.blockchain

      return {
        token,
        chain,
        chainAbbr: getChainAbbrFromSlug(chain),
        chainIconSrc: getChainIconSrcFromSlug(chain),
        balanceBase: balance,
        usdValue,
        balanceRaw: quantityRaw,
        formattedUsd,
      }
    })

    const byToken = new Map<string, Array<TokenBalanceRow>>()
    for (const row of tokenRows) {
      if (row.balanceBase <= 0n) continue
      const tokenKey = row.token.symbol.trim().toUpperCase() || row.token.id
      const existing = byToken.get(tokenKey)
      if (existing) {
        existing.push(row)
        continue
      }
      byToken.set(tokenKey, [row])
    }

    return Array.from(byToken.entries())
      .map(([tokenKey, rows]) => {
        const sortedRows = rows.slice().sort((a, b) => {
          const aUsd = a.usdValue ?? -1
          const bUsd = b.usdValue ?? -1
          if (aUsd !== bUsd) return bUsd - aUsd
          return a.chainAbbr.localeCompare(b.chainAbbr)
        })
        const hasUsdValue = sortedRows.some((row) => row.usdValue !== null)
        const totalUsdValue = sortedRows.reduce(
          (sum, row) => sum + (row.usdValue ?? 0),
          0,
        )
        const hasMultipleChains =
          new Set(sortedRows.map((row) => row.chain)).size > 1
        const token = sortedRows[0].token
        return {
          tokenKey,
          symbol: token.symbol || tokenKey,
          icon: token.icon,
          hasMultipleChains,
          hasUsdValue,
          totalUsdValue,
          rows: sortedRows,
        }
      })
      .sort((a, b) => {
        if (a.totalUsdValue !== b.totalUsdValue) {
          return b.totalUsdValue - a.totalUsdValue
        }
        return a.symbol.localeCompare(b.symbol)
      })
  }, [intents.balancesByTokenId, intents.tokens])

  return (
    <section className="t-panel">
      <div className="flex items-start justify-between gap-3">
        <h2 className="t-panel-title">INTENTS BALANCES</h2>
      </div>

      {!hasActiveWallet ? (
        <div className="mt-3 text-t10 text-muted">
          Connect your wallet to view Intents balances.
        </div>
      ) : !isSupportedActiveWallet ? (
        <div className="mt-3 text-t10 text-muted">
          Intents balance view is supported for NEAR/EVM/Solana/Passkey wallets
          only.
        </div>
      ) : !intents.intentsAccountId ? (
        <div className="mt-3 text-t10 text-muted">
          Unable to derive Intents account ID for the connected wallet.
        </div>
      ) : intents.error ? (
        <AppErrorPanel error={intents.error} className="mt-3" />
      ) : intents.isLoading ? (
        <div className="mt-3 text-t10 text-muted">Loading…</div>
      ) : (
        <div className="mt-3 space-y-3 text-t10">
          <div className="flex items-start justify-between gap-3">
            <span className="font-bold">Intents account</span>
            <span className="min-w-0 font-mono">
              <Address address={intents.intentsAccountId} copyable />
            </span>
          </div>

          {groupedNonZeroBalances.length === 0 ? (
            <div className="text-t10 text-muted">No non-zero balances.</div>
          ) : (
            <div className="border border-ink bg-paper">
              {groupedNonZeroBalances.map((group) => {
                const isSingleWithdrawRow =
                  !group.hasMultipleChains && group.rows.length === 1
                const singleRow = isSingleWithdrawRow ? group.rows[0] : null

                if (singleRow) {
                  return (
                    <div
                      key={group.tokenKey}
                      className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-3 border-b border-ink bg-paper px-2 py-1 last:border-b-0"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate font-bold uppercase tracking-wide">
                        {group.icon ? (
                          <img
                            src={group.icon}
                            alt=""
                            className="h-4 w-4 shrink-0 object-contain"
                          />
                        ) : (
                          <span className="h-4 w-4 shrink-0 border border-ink" />
                        )}
                        <span className="truncate">{group.symbol}</span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <TokenAmount value={singleRow.balanceRaw} />
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        {singleRow.formattedUsd
                          ? `($${singleRow.formattedUsd})`
                          : '—'}
                      </span>
                      <button
                        type="button"
                        className="t-btn"
                        onClick={() => {
                          setWithdrawSelection({
                            token: singleRow.token,
                            balanceBase: singleRow.balanceBase,
                          })
                        }}
                      >
                        Withdraw
                      </button>
                    </div>
                  )
                }

                const chainCounts = group.rows.reduce((counts, row) => {
                  counts.set(row.chain, (counts.get(row.chain) ?? 0) + 1)
                  return counts
                }, new Map<string, number>())

                return (
                  <div
                    key={group.tokenKey}
                    className="border-b border-ink last:border-b-0"
                  >
                    <div className="flex items-center gap-2 border-b border-ink bg-paper px-2 py-1 text-t9 font-bold uppercase tracking-wide text-muted">
                      {group.icon ? (
                        <img
                          src={group.icon}
                          alt=""
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                      ) : (
                        <span className="h-4 w-4 shrink-0 border border-ink" />
                      )}

                      <span className="truncate">{group.symbol}</span>
                      <span className="ml-auto shrink-0 tabular-nums text-t9 font-normal">
                        {group.hasUsdValue
                          ? `($${formatUsd(group.totalUsdValue)})`
                          : '—'}
                      </span>
                    </div>

                    <div className="text-t10">
                      {group.rows.map((row) => (
                        <div
                          key={row.token.id}
                          className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-3 border-b border-ink bg-paper pl-7 pr-2 py-1 last:border-b-0"
                        >
                          <span className="flex min-w-0 items-center gap-2 truncate text-muted">
                            {row.chainIconSrc ? (
                              <img
                                src={row.chainIconSrc}
                                alt=""
                                className="h-4 w-4 shrink-0 object-contain opacity-70"
                              />
                            ) : (
                              <span className="h-4 min-w-6 shrink-0 border border-ink px-1 text-t9 font-bold uppercase tabular-nums">
                                {row.chainAbbr}
                              </span>
                            )}
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate font-bold">
                                {row.chainAbbr}
                              </span>
                              {(chainCounts.get(row.chain) ?? 0) > 1 ? (
                                <Identifier
                                  value={row.token.id}
                                  className="truncate text-t9 text-muted"
                                  startChars={10}
                                  endChars={8}
                                />
                              ) : null}
                            </span>
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            <TokenAmount value={row.balanceRaw} />
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            {row.formattedUsd ? `($${row.formattedUsd})` : '—'}
                          </span>
                          <button
                            type="button"
                            className="t-btn"
                            onClick={() => {
                              setWithdrawSelection({
                                token: row.token,
                                balanceBase: row.balanceBase,
                              })
                            }}
                          >
                            Withdraw
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {intents.errors.length > 0 ? (
            <details className="border border-ink bg-paper p-2 text-t9 text-muted">
              <summary className="cursor-pointer select-none font-bold">
                Some balances failed to load ({intents.errors.length})
              </summary>
              <ul className="mt-3 list-disc space-y-1 pl-5">
                {intents.errors.map((e) => (
                  <li key={e.tokenId} className="break-all">
                    <div className="font-bold text-ink">
                      <Identifier value={e.tokenId} />
                    </div>
                    <AppErrorPanel error={e.error} className="mt-2" />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}

      <IntentsBalanceWithdrawModal
        isOpen={Boolean(withdrawSelection)}
        originToken={withdrawSelection?.token ?? null}
        originBalanceBase={withdrawSelection?.balanceBase ?? null}
        intentsAccountId={intents.intentsAccountId}
        availableTokens={intents.tokens}
        onClose={() => {
          setWithdrawSelection(null)
        }}
        onSuccess={intents.refetch}
      />
    </section>
  )
}
