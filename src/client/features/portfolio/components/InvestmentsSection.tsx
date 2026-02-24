import { Link } from '@tanstack/react-router'

import type { InvestmentRow } from '@/shared/domain/types'
import { Identifier } from '@/client/ui/components/Identifier'
import {
  formatSignedPnlPctFromPercent,
  formatSignedPnlUsd,
  pnlToneClass,
} from '@/client/ui/lib/pnlDisplay'
import { formatUtcYMD } from '@/shared/format'

type InvestmentsSectionProps = {
  investments: Array<InvestmentRow>
  intentsAccountId?: string | null
  onExitInvestment?: (investment: InvestmentRow) => void
  onExportHistoryCsv?: () => void
  isExporting?: boolean
}

export function InvestmentsSection(props: InvestmentsSectionProps) {
  const hasWalletPosition = Boolean(props.intentsAccountId)

  return (
    <section className="t-panel">
      <div className="flex items-start justify-between gap-3">
        <h2 className="t-panel-title">INVESTMENTS</h2>
        {hasWalletPosition && props.onExportHistoryCsv ? (
          <button
            type="button"
            className="t-btn"
            disabled={props.isExporting}
            onClick={() => props.onExportHistoryCsv?.()}
          >
            {props.isExporting ? 'EXPORTING…' : 'EXPORT CSV'}
          </button>
        ) : null}
      </div>

      {!props.intentsAccountId ? (
        <div className="mt-3 text-t10 text-muted">
          Connect your wallet to view investments.
        </div>
      ) : props.investments.length === 0 ? (
        <div className="mt-3 text-t10 text-muted">No investments yet.</div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-t10">
            <thead>
              <tr className="border-b border-ink bg-paper">
                <th className="py-1 pr-4">BUCKET</th>
                <th className="py-1 pr-4">CREATED</th>
                <th className="py-1 pr-4">STATUS</th>
                <th className="py-1 pr-4">INVESTED (USD)</th>
                <th className="py-1 pr-4">VALUE (USD)</th>
                <th className="py-1 pr-4">PnL (USD)</th>
                <th className="py-1 pr-4">PnL %</th>
                <th className="py-1 pr-4">INVESTMENT</th>
                <th className="py-1 pr-0 text-right">x</th>
              </tr>
            </thead>
            <tbody>
              {props.investments.map((row) => (
                <tr key={row.investmentId} className="border-b border-ink/20">
                  <td className="py-1 pr-4 font-bold">{row.bucketName}</td>
                  <td className="py-1 pr-4 tabular-nums">
                    {formatUtcYMD(row.createdAt)}
                  </td>
                  <td className="py-1 pr-4 text-t9 tabular-nums">
                    {row.status}
                  </td>
                  <td className="py-1 pr-4 tabular-nums">${row.investedUsd}</td>
                  <td className="py-1 pr-4 tabular-nums">${row.valueUsd}</td>
                  <td
                    className={`py-1 pr-4 tabular-nums ${pnlToneClass(row.pnlUsd)}`}
                  >
                    {formatSignedPnlUsd(row.pnlUsd)}
                  </td>
                  <td
                    className={`py-1 pr-4 tabular-nums ${pnlToneClass(row.pnlPct)}`}
                  >
                    {formatSignedPnlPctFromPercent(row.pnlPct)}
                  </td>
                  <td className="py-1 pr-4">
                    <Link
                      to="/portfolio/investments/$id"
                      params={{ id: row.investmentId }}
                      className="t-link font-mono tabular-nums"
                    >
                      <Identifier value={row.investmentId} />
                    </Link>
                  </td>
                  <td className="py-1 pr-0 text-right">
                    <button
                      type="button"
                      className="t-btn px-2 py-0.5 text-t9 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label={`Exit ${row.bucketName} position`}
                      disabled={
                        !props.onExitInvestment ||
                        (row.status !== 'RUNNING' && row.status !== 'OPEN')
                      }
                      onClick={() => props.onExitInvestment?.(row)}
                    >
                      x
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
