import type { QuotePreview as QuotePreviewType } from '@/shared/domain/types'
import { QuoteTokenLabel } from '@/client/ui/components/QuoteTokenLabel'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import { formatUsd, parseUsd } from '@/shared/format'

const DECIMAL_DISPLAY_RE = /^\d+(\.\d+)?$/
const EXIT_DISCLAIMER_TEXT =
  'Exit quote via 1Click. USD values are display-only.'
const LEG_AMOUNT_TOTAL_LENGTH = 6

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

  if (disclaimer === EXIT_DISCLAIMER_TEXT) return null

  if (disclaimer.startsWith(`${EXIT_DISCLAIMER_TEXT} `)) {
    const next = disclaimer.slice(EXIT_DISCLAIMER_TEXT.length).trim()
    return next.length > 0 ? next : null
  }

  return disclaimer
}

export function QuotePreview({ preview }: { preview: QuotePreviewType }) {
  const isCloseQuote = preview.kind === 'EXIT'
  const isRebalanceQuote = preview.kind === 'REBALANCE'

  const feesUsd = (() => {
    if (preview.legs.length === 0) return null

    let totalInUsd = 0
    let totalOutUsd = 0

    for (const leg of preview.legs) {
      if (!leg.spendAmountUsd || !leg.estimatedOutAmountUsd) return null
      totalInUsd += parseUsd(leg.spendAmountUsd)
      totalOutUsd += parseUsd(leg.estimatedOutAmountUsd)
    }

    const est = totalInUsd - totalOutUsd
    if (!Number.isFinite(est)) return null
    return Math.max(0, est)
  })()
  const receiveTokenTotal = (() => {
    if (!isCloseQuote) return null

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
  })()
  const disclaimer = formatQuoteDisclaimer(preview)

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
            {isCloseQuote
              ? 'Receive token'
              : isRebalanceQuote
                ? 'Representative funding'
                : 'Funding'}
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
          <span className="font-bold">
            {isCloseQuote
              ? 'Sell'
              : isRebalanceQuote
                ? 'Representative spend'
                : 'Spend'}
          </span>
          <TokenAmount value={preview.spendAmount} className="tabular-nums" />
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span className="font-bold">Est. fees</span>
          <span className="tabular-nums">
            {feesUsd === null ? '—' : `$${formatUsd(feesUsd)}`}
          </span>
        </div>
      </div>

      <div className="mt-4 text-t10">
        <div className="font-bold">
          {isCloseQuote
            ? 'Leg closes (EXACT_INPUT)'
            : isRebalanceQuote
              ? 'Rebalance legs (EXACT_INPUT)'
              : 'Leg allocations (EXACT_INPUT)'}
        </div>
        <ul className="mt-2 space-y-2">
          {preview.legs.map((leg, idx) => {
            const outputAmount =
              normalizeDisplayAmount(leg.estimatedOutAmountFormatted) ??
              normalizeDisplayAmount(leg.estimatedOutAmount)
            const inputAmount = normalizeDisplayAmount(leg.spendAmount)
            const legPriceRatio = formatLegPriceRatio({
              inputAmount,
              outputAmount,
            })
            const inputToken = isCloseQuote
              ? {
                  assetId: leg.assetId,
                  symbol: leg.token?.symbol,
                  icon: leg.token?.icon,
                  fallback: undefined,
                }
              : isRebalanceQuote
                ? {
                    assetId: leg.originAssetId ?? preview.fundingTokenId,
                    symbol: leg.originToken?.symbol,
                    icon: leg.originToken?.icon,
                    fallback: undefined,
                  }
                : {
                    assetId: preview.fundingTokenId,
                    symbol: preview.fundingToken?.symbol,
                    icon: preview.fundingToken?.icon,
                    fallback: 'raw' as const,
                  }
            const outputToken = isCloseQuote
              ? {
                  assetId: preview.fundingTokenId,
                  symbol: preview.fundingToken?.symbol,
                  icon: preview.fundingToken?.icon,
                  fallback: 'raw' as const,
                }
              : {
                  assetId: leg.assetId,
                  symbol: leg.token?.symbol,
                  icon: leg.token?.icon,
                  fallback: undefined,
                }
            const inputRateToken = resolveRateTokenLabel({
              symbol: inputToken.symbol,
              assetId: inputToken.assetId,
            })
            const outputRateToken = resolveRateTokenLabel({
              symbol: outputToken.symbol,
              assetId: outputToken.assetId,
            })

            return (
              <li key={`${leg.assetId}:${idx}`} className="grid gap-1">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-t10 tabular-nums">
                  <div className="flex min-w-0 flex-nowrap items-center justify-end gap-1 overflow-hidden whitespace-nowrap">
                    <TokenAmount
                      value={inputAmount}
                      totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                      className="tabular-nums"
                    />
                    <QuoteTokenLabel
                      assetId={inputToken.assetId}
                      symbol={inputToken.symbol}
                      icon={inputToken.icon}
                      fallback={inputToken.fallback}
                      className="min-w-0"
                    />
                  </div>
                  <span className="justify-self-center px-1 text-muted">→</span>
                  <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden whitespace-nowrap">
                    <TokenAmount
                      value={outputAmount}
                      totalLength={LEG_AMOUNT_TOTAL_LENGTH}
                      className="tabular-nums"
                    />
                    <QuoteTokenLabel
                      assetId={outputToken.assetId}
                      symbol={outputToken.symbol}
                      icon={outputToken.icon}
                      fallback={outputToken.fallback}
                      className="min-w-0"
                    />
                  </div>
                </div>
                <div className="text-right text-t9 text-muted tabular-nums">
                  {legPriceRatio === '—'
                    ? 'rate: unavailable'
                    : `rate: 1 ${inputRateToken} = ${legPriceRatio} ${outputRateToken}`}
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
