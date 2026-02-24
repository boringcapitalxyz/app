import { InvestmentsSection } from './InvestmentsSection'
import { PortfolioSection } from './PortfolioSection'
import type { TokenSymbolDetail } from './InvestmentsSection'
import type {
  Benchmarks,
  Holding,
  InvestmentRow,
  PnLSummary,
} from '@/shared/domain/types'

export type PnLDashboardProps = {
  benchmarks: Benchmarks
  benchmarkInterval?: 'day' | 'hour'
  investments: Array<InvestmentRow>
  bucketCompositionById?: Map<string, Array<TokenSymbolDetail>>
  holdings?: Array<Holding>
  pnlSummary?: PnLSummary | null
  asOf?: Date | string | null
  intentsAccountId?: string | null
  onExitInvestment?: (investment: InvestmentRow) => void
  onExportHistoryCsv?: () => void
  isExporting?: boolean
}

export function PnLDashboard(props: PnLDashboardProps) {
  return (
    <div className="space-y-6">
      <PortfolioSection
        benchmarks={props.benchmarks}
        benchmarkInterval={props.benchmarkInterval}
        investments={props.investments}
        holdings={props.holdings}
        pnlSummary={props.pnlSummary}
        asOf={props.asOf}
        intentsAccountId={props.intentsAccountId}
      />
      <InvestmentsSection
        investments={props.investments}
        bucketCompositionById={props.bucketCompositionById}
        intentsAccountId={props.intentsAccountId}
        onExitInvestment={props.onExitInvestment}
        onExportHistoryCsv={props.onExportHistoryCsv}
        isExporting={props.isExporting}
      />
    </div>
  )
}
