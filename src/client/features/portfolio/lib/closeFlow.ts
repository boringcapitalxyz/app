import type { InvestmentRow } from '@/shared/domain/types'
import type { PreparedOrderLifecyclePhase } from '@/client/features/orders/hooks/usePreparedOrderLifecycle'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'

export type CloseToSymbol = 'USDC' | 'USDT'

export type CloseSkippedLegReason = 'TOO_SMALL_OR_UNROUTABLE'

export type CloseSymbolOption = { symbol: CloseToSymbol; icon?: string }

export type CloseSkippedLeg = {
  assetId: string
  symbol?: string
  icon?: string
  amountBase: string
  weightBps: number
  reason: CloseSkippedLegReason
}

export type CloseInvestmentDialogConfirmArgs =
  | {
      intent: 'EXIT'
      investment: InvestmentRow
      closeToSymbol: CloseToSymbol
    }
  | {
      intent: 'CLOSE_OPEN'
      investment: InvestmentRow
    }

export type CloseInvestmentDialogExecutionState = {
  phase: Exclude<PreparedOrderLifecyclePhase, 'IDLE'>
  orderId: string | null
  status: string | null
  updatedAt?: Date | null
  isRefreshing?: boolean
  error?: PresentedAppError | null
  linkedInvestmentId?: string | null
}
