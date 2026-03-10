import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'
import type { RebalancePreviewResult } from '@/server/services/orderLifecycle'
import { QuoteTokenLabel } from '@/client/ui/components/QuoteTokenLabel'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import { signedColorClass } from '@/client/ui/lib/signedColorClass'
import { formatSignedPct, formatUsd, parseUsd } from '@/shared/format'

const DECIMAL_DISPLAY_RE = /^\d+(\.\d+)?$/
const EXIT_DISCLAIMER_TEXT =
  'Exit quote via 1Click. USD values are display-only.'
const REBALANCE_DISCLAIMER_TEXT =
  'Rebalance quote via 1Click. Representative funding token shown for compatibility only. USD values are display-only.'
const REBALANCE_RESIDUAL_NOTE_RE =
  /^Skipped \d+ leg\(s\); residual drift remains\.$/
const LEG_AMOUNT_TOTAL_LENGTH = 6
const TINY_USD_EPSILON = 0.005

type RebalanceQuoteContext = Pick<
  RebalancePreviewResult,
  | 'assets'
  | 'proposedLegs'
  | 'skippedLegCount'
  | 'totalPortfolioValueUsd'
  | 'totalDriftUsd'
  | 'totalDriftAddressedUsd'
  | 'residualDriftUsd'
>

type QuoteTokenView = {
  assetId: string
  symbol?: string | null
  icon?: string | null
  fallback?: 'identifier' | 'raw'
}

type LegDisplay = {
  inputAmount: string | null
  outputAmount: string | null
  minOutAmount: string | null
  legPriceRatio: string
  inputToken: QuoteTokenView
  outputToken: QuoteTokenView
  inputRateToken: string
  outputRateToken: string
}

function normalizeDisplayAmount(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function parseFinitePositiveDecimal(
  value: string | null | undefined,
): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.length) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed
}

function formatLegPriceRatio(args: {
  inputAmount: string | null
  outputAmount: string | null
}): string {
  const input = parseFinitePositiveDecimal(args.inputAmount)
  const output = parseFinitePositiveDecimal(args.outputAmount)
  if (input === null || output === null) return '—'

  const ratio = output / input
  if (!Number.isFinite(ratio) || ratio <= 0) return '—'

  const fixed = ratio >= 1 ? ratio.toFixed(6) : ratio.toFixed(10)
  return fixed.replace(/\.?0+$/, '')
}

function resolveRateTokenLabel(args: {
  symbol: string | null | undefined
  assetId: string
}): string {
  const symbol = args.symbol?.trim()
  if (symbol && symbol.length > 0) return symbol
  return args.assetId.trim()
}

function sumDisplayAmounts(values: Array<string>): string | null {
  if (values.length === 0) return null

  let maxFractionDigits = 0
  for (const value of values) {
    if (!DECIMAL_DISPLAY_RE.test(value)) return null
    const dotIdx = value.indexOf('.')
    const fractionDigits = dotIdx === -1 ? 0 : value.length - dotIdx - 1
    if (fractionDigits > maxFractionDigits) {
      maxFractionDigits = fractionDigits
    }
  }

  let sum = 0n
  for (const value of values) {
    const [whole = '0', fractionRaw = ''] = value.split('.')
    const fraction = fractionRaw.padEnd(maxFractionDigits, '0')
    const combined = `${whole}${fraction}`.replace(/^0+(?=\d)/, '')
    sum += BigInt(combined.length > 0 ? combined : '0')
  }

  if (maxFractionDigits === 0) return sum.toString()

  const raw = sum.toString().padStart(maxFractionDigits + 1, '0')
  const whole = raw.slice(0, raw.length - maxFractionDigits)
  const fraction = raw.slice(raw.length - maxFractionDigits).replace(/0+$/, '')
  return fraction.length > 0 ? `${whole}.${fraction}` : whole
}

function formatQuoteDisclaimer(preview: QuotePreviewType): string | null {
  const disclaimer = preview.disclaimer.trim()
  if (!disclaimer.length) return null

  if (preview.kind === 'EXIT') {
    if (disclaimer === EXIT_DISCLAIMER_TEXT) return null
    if (disclaimer.startsWith(`${EXIT_DISCLAIMER_TEXT} `)) {
      const next = disclaimer.slice(EXIT_DISCLAIMER_TEXT.length).trim()
      return next.length > 0 ? next : null
    }
    return disclaimer
  }

  if (preview.kind === 'REBALANCE') {
    if (disclaimer === REBALANCE_DISCLAIMER_TEXT) return null
    if (disclaimer.startsWith(`${REBALANCE_DISCLAIMER_TEXT} `)) {
      const next = disclaimer.slice(REBALANCE_DISCLAIMER_TEXT.length).trim()
      if (!next.length) return null
      if (REBALANCE_RESIDUAL_NOTE_RE.test(next)) return null
      return next
    }
    return disclaimer
  }

  return disclaimer
}

function getFeesUsd(preview: QuotePreviewType): number | null {
  if (preview.legs.length === 0) return null

  let totalInUsd = 0
  let totalOutUsd = 0

  for (const leg of preview.legs) {
    if (!leg.spendAmountUsd || !leg.estimatedOutAmountUsd) return null
    totalInUsd += parseUsd(leg.spendAmountUsd)
    totalOutUsd += parseUsd(leg.estimatedOutAmountUsd)
  }

  const estimatedFees = totalInUsd - totalOutUsd
  if (!Number.isFinite(estimatedFees)) return null
  return Math.max(0, estimatedFees)
}

function getCloseReceiveTokenTotal(preview: QuotePreviewType): string | null {
  if (preview.kind !== 'EXIT') return null

  const outputs = preview.legs.map((leg) => {
    return (
      normalizeDisplayAmount(leg.estimatedOutAmountFormatted) ??
      normalizeDisplayAmount(leg.estimatedOutAmount)
    )
  })
  if (outputs.some((value) => value === null)) return null

  return sumDisplayAmounts(
    outputs.filter((value): value is string => Boolean(value)),
  )
}

function buildLegDisplay(
  preview: QuotePreviewType,
  leg: QuotePreviewType['legs'][number],
): LegDisplay {
  const isCloseQuote = preview.kind === 'EXIT'
  const isRebalanceQuote = preview.kind === 'REBALANCE'
  const inputAmount = normalizeDisplayAmount(leg.spendAmount)
  const outputAmount =
    normalizeDisplayAmount(leg.estimatedOutAmountFormatted) ??
    normalizeDisplayAmount(leg.estimatedOutAmount)
  const inputToken: QuoteTokenView = isCloseQuote
    ? {
        assetId: leg.assetId,
        symbol: leg.token?.symbol,
        icon: leg.token?.icon,
      }
    : isRebalanceQuote
      ? {
          assetId: leg.originAssetId ?? preview.fundingTokenId,
          symbol: leg.originToken?.symbol,
          icon: leg.originToken?.icon,
        }
      : {
          assetId: preview.fundingTokenId,
          symbol: preview.fundingToken?.symbol,
          icon: preview.fundingToken?.icon,
          fallback: 'raw',
        }
  const outputToken: QuoteTokenView = isCloseQuote
    ? {
        assetId: preview.fundingTokenId,
        symbol: preview.fundingToken?.symbol,
        icon: preview.fundingToken?.icon,
        fallback: 'raw',
      }
    : {
        assetId: leg.assetId,
        symbol: leg.token?.symbol,
        icon: leg.token?.icon,
      }

  return {
    inputAmount,
    outputAmount,
    minOutAmount:
      normalizeDisplayAmount(leg.minOutAmountFormatted) ??
      normalizeDisplayAmount(leg.minOutAmount),
    legPriceRatio: formatLegPriceRatio({
      inputAmount,
      outputAmount,
    }),
    inputToken,
    outputToken,
    inputRateToken: resolveRateTokenLabel({
      symbol: inputToken.symbol,
      assetId: inputToken.assetId,
    }),
    outputRateToken: resolveRateTokenLabel({
      symbol: outputToken.symbol,
      assetId: outputToken.assetId,
    }),
  }
}

function formatUsdWithSymbol(value: number | null): string {
  if (value === null) return '—'
  return `$${formatUsd(value)}`
}

function formatWeightPct(weightBps: number): string {
  return `${(weightBps / 100).toFixed(2)}%`
}

function formatWeightDelta(currentWeightBps: number, targetWeightBps: number) {
  return `${formatSignedPct((targetWeightBps - currentWeightBps) / 100)}%`
}

function formatRebalanceAction(driftUsd: number): string {
  const magnitude = Math.abs(driftUsd)
  if (magnitude < TINY_USD_EPSILON) return 'HOLD'
  const amountText = `$${formatUsd(magnitude)}`
  return driftUsd > 0 ? `SELL ${amountText}` : `BUY ${amountText}`
}

function formatRebalanceRate(display: LegDisplay): string {
  if (display.legPriceRatio === '—') return 'unavailable'
  return `1 ${display.inputRateToken} = ${display.legPriceRatio} ${display.outputRateToken}`
}

function SummaryMetric(props: { label: string; value: string }) {
  return (
    <div className="border border-ink p-2">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        {props.label}
      </div>
      <div className="mt-1 text-t10 font-bold tabular-nums">{props.value}</div>
    </div>
  )
}

function renderGenericPreview(args: {
  preview: QuotePreviewType
  feesUsd: number | null
  receiveTokenTotal: string | null
  disclaimer: string | null
}) {
  const { preview, feesUsd, receiveTokenTotal, disclaimer } = args
  const isCloseQuote = preview.kind === 'EXIT'

  return (
    <section className="t-panel">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="t-panel-title">QUOTE PREVIEW</h2>
        <div className="text-t9 text-muted">
          slippage: <span className="font-bold">{preview.slippageBps}</span> bps
        </div>
      </div>

      <div className="mt-3 text-t10">
        <div className="flex items-center justify-between">
          <span className="font-bold">
            {isCloseQuote ? 'Receive token' : 'Funding'}
          </span>
          {isCloseQuote ? (
            <span className="flex items-center gap-2">
              <TokenAmount
                value={receiveTokenTotal}
                className="tabular-nums"
                fallback="—"
              />
              <QuoteTokenLabel
                assetId={preview.fundingTokenId}
                symbol={preview.fundingToken?.symbol}
                icon={preview.fundingToken?.icon}
                fallback="raw"
              />
            </span>
          ) : (
            <QuoteTokenLabel
              assetId={preview.fundingTokenId}
              symbol={preview.fundingToken?.symbol}
              icon={preview.fundingToken?.icon}
              fallback="raw"
            />
          )}
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">{isCloseQuote ? 'Sell' : 'Spend'}</span>
          <TokenAmount value={preview.spendAmount} className="tabular-nums" />
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">Est. fees</span>
          <span className="tabular-nums">{formatUsdWithSymbol(feesUsd)}</span>
        </div>
      </div>

      <div className="mt-4 text-t10">
        <div className="font-bold">
          {isCloseQuote
            ? 'Leg closes (EXACT_INPUT)'
            : 'Leg allocations (EXACT_INPUT)'}
        </div>
        <ul className="mt-2 space-y-2">
          {preview.legs.map((leg, idx) => {
            const display = buildLegDisplay(preview, leg)

            return (
              <li key={`${leg.assetId}:${idx}`} className="grid gap-1">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-t10 tabular-nums">
                  <div className="flex min-w-0 flex-nowrap items-center justify-end gap-1 overflow-hidden whitespace-nowrap">
                    <TokenAmount
                      value={display.inputAmount}
                      totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                      className="tabular-nums"
                    />
                    <QuoteTokenLabel
                      assetId={display.inputToken.assetId}
                      symbol={display.inputToken.symbol}
                      icon={display.inputToken.icon}
                      fallback={display.inputToken.fallback}
                      className="min-w-0"
                    />
                  </div>
                  <span className="justify-self-center px-1 text-muted">→</span>
                  <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden whitespace-nowrap">
                    <TokenAmount
                      value={display.outputAmount}
                      totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                      className="tabular-nums"
                    />
                    <QuoteTokenLabel
                      assetId={display.outputToken.assetId}
                      symbol={display.outputToken.symbol}
                      icon={display.outputToken.icon}
                      fallback={display.outputToken.fallback}
                      className="min-w-0"
                    />
                  </div>
                </div>
                <div className="text-right text-t9 text-muted tabular-nums">
                  {display.legPriceRatio === '—'
                    ? 'rate: unavailable'
                    : `rate: 1 ${display.inputRateToken} = ${display.legPriceRatio} ${display.outputRateToken}`}
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      {disclaimer ? (
        <p className="mt-4 text-t9 text-muted">{disclaimer}</p>
      ) : null}
    </section>
  )
}

function renderRebalancePreview(args: {
  preview: QuotePreviewType
  feesUsd: number | null
  disclaimer: string | null
  rebalanceContext?: RebalanceQuoteContext
}) {
  const { preview, feesUsd, disclaimer, rebalanceContext } = args
  const summaryMetrics = rebalanceContext
    ? [
        {
          label: 'Portfolio value',
          value: formatUsdWithSymbol(rebalanceContext.totalPortfolioValueUsd),
        },
        {
          label: 'Total drift',
          value: formatUsdWithSymbol(rebalanceContext.totalDriftUsd),
        },
        {
          label: 'Addressed',
          value: formatUsdWithSymbol(rebalanceContext.totalDriftAddressedUsd),
        },
        {
          label: 'Residual',
          value: formatUsdWithSymbol(rebalanceContext.residualDriftUsd),
        },
        {
          label: 'Slippage',
          value: `${preview.slippageBps} bps`,
        },
        {
          label: 'Est. fees',
          value: formatUsdWithSymbol(feesUsd),
        },
      ]
    : [
        {
          label: 'Routes',
          value: `${preview.legs.length}`,
        },
        {
          label: 'Slippage',
          value: `${preview.slippageBps} bps`,
        },
        {
          label: 'Est. fees',
          value: formatUsdWithSymbol(feesUsd),
        },
      ]

  return (
    <section className="t-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-panel-title">REBALANCE REVIEW</h2>
        {rebalanceContext ? (
          <div className="text-t9 text-muted">
            routes: <span className="font-bold">{preview.legs.length}</span>
            {' / '}skipped:{' '}
            <span className="font-bold">
              {rebalanceContext.skippedLegCount}
            </span>
          </div>
        ) : null}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {summaryMetrics.map((metric) => (
          <SummaryMetric
            key={metric.label}
            label={metric.label}
            value={metric.value}
          />
        ))}
      </div>

      {rebalanceContext ? (
        <div className="mt-4 text-t10">
          <div className="font-bold">ASSET CHANGES</div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-t9">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 pr-3">ASSET</th>
                  <th className="py-1 pr-3 text-right">CURRENT</th>
                  <th className="py-1 pr-3 text-right">TARGET</th>
                  <th className="py-1 pr-3 text-right">DELTA</th>
                  <th className="py-1 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                {rebalanceContext.assets.map((asset) => {
                  const weightDeltaPct =
                    (asset.targetWeightBps - asset.currentWeightBps) / 100

                  return (
                    <tr
                      key={asset.assetId}
                      className="border-b border-ink/20 last:border-0"
                    >
                      <td className="py-1 pr-3 font-bold">
                        <QuoteTokenLabel
                          assetId={asset.assetId}
                          symbol={asset.symbol}
                          icon={asset.icon}
                        />
                      </td>
                      <td className="py-1 pr-3 text-right tabular-nums">
                        {formatWeightPct(asset.currentWeightBps)}
                      </td>
                      <td className="py-1 pr-3 text-right tabular-nums">
                        {formatWeightPct(asset.targetWeightBps)}
                      </td>
                      <td className="py-1 pr-3 text-right tabular-nums">
                        <span
                          className={[
                            'font-bold',
                            signedColorClass(weightDeltaPct, {
                              neutral: 'text-muted',
                            }) ?? 'text-muted',
                          ].join(' ')}
                        >
                          {formatWeightDelta(
                            asset.currentWeightBps,
                            asset.targetWeightBps,
                          )}
                        </span>
                      </td>
                      <td className="py-1 text-right font-bold tabular-nums">
                        {formatRebalanceAction(asset.driftUsd)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="mt-4 text-t10">
        <div className="font-bold">ROUTES</div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[52rem] border-collapse text-left text-t9">
            <thead>
              <tr className="border-b border-ink">
                <th className="py-1 pr-3">FROM</th>
                <th className="py-1 pr-3">TO</th>
                <th className="py-1 pr-3 text-right">SELL</th>
                <th className="py-1 pr-3 text-right">EST BUY</th>
                <th className="py-1 text-right">RATE</th>
              </tr>
            </thead>
            <tbody>
              {preview.legs.map((leg, idx) => {
                const display = buildLegDisplay(preview, leg)
                const plannedValueUsd =
                  rebalanceContext?.proposedLegs[idx]?.plannedValueUsd ??
                  (leg.spendAmountUsd ? parseUsd(leg.spendAmountUsd) : null)

                return (
                  <tr
                    key={`${leg.assetId}:${idx}`}
                    className="border-b border-ink/20 align-top last:border-0"
                  >
                    <td className="py-1 pr-3">
                      <QuoteTokenLabel
                        assetId={display.inputToken.assetId}
                        symbol={display.inputToken.symbol}
                        icon={display.inputToken.icon}
                        fallback={display.inputToken.fallback}
                        className="max-w-[12rem]"
                      />
                    </td>
                    <td className="py-1 pr-3">
                      <QuoteTokenLabel
                        assetId={display.outputToken.assetId}
                        symbol={display.outputToken.symbol}
                        icon={display.outputToken.icon}
                        fallback={display.outputToken.fallback}
                        className="max-w-[12rem]"
                      />
                    </td>
                    <td className="py-1 pr-3 text-right">
                      <div className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                        <TokenAmount
                          value={display.inputAmount}
                          totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                          className="tabular-nums"
                        />
                        <QuoteTokenLabel
                          assetId={display.inputToken.assetId}
                          symbol={display.inputToken.symbol}
                          icon={display.inputToken.icon}
                          fallback={display.inputToken.fallback}
                        />
                      </div>
                      {plannedValueUsd !== null ? (
                        <div className="mt-1 text-t9 text-muted tabular-nums">
                          planned {formatUsdWithSymbol(plannedValueUsd)}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-1 pr-3 text-right">
                      <div className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                        <TokenAmount
                          value={display.outputAmount}
                          totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                          className="tabular-nums"
                        />
                        <QuoteTokenLabel
                          assetId={display.outputToken.assetId}
                          symbol={display.outputToken.symbol}
                          icon={display.outputToken.icon}
                          fallback={display.outputToken.fallback}
                        />
                      </div>
                      {display.minOutAmount ? (
                        <div className="mt-1 text-t9 text-muted tabular-nums">
                          min {display.minOutAmount} {display.outputRateToken}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-1 text-right text-t9 text-muted tabular-nums">
                      {formatRebalanceRate(display)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {disclaimer ? (
        <p className="mt-4 text-t9 text-muted">{disclaimer}</p>
      ) : null}
    </section>
  )
}

export function QuotePreview({
  preview,
  rebalanceContext,
}: {
  preview: QuotePreviewType
  rebalanceContext?: RebalanceQuoteContext
}) {
  const feesUsd = getFeesUsd(preview)
  const receiveTokenTotal = getCloseReceiveTokenTotal(preview)
  const disclaimer = formatQuoteDisclaimer(preview)

  if (preview.kind === 'REBALANCE') {
    return renderRebalancePreview({
      preview,
      feesUsd,
      disclaimer,
      rebalanceContext,
    })
  }

  return renderGenericPreview({
    preview,
    feesUsd,
    receiveTokenTotal,
    disclaimer,
  })
}
