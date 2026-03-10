import { previewExitOrder } from './orderLifecycle.exit'
import { previewOrder } from './orderLifecycle.invest'
import type { PreviewInput, PreviewResult } from './orderLifecycle.types'

export type {
  CancelPreparedOrderInput,
  CancelPreparedOrderResult,
  CloseOpenInvestmentInput,
  ConfirmOrderInput,
  ExitPreviewResponse,
  ExitPreviewResult,
  ExitInvestmentInput,
  InvestPreviewResult,
  PreviewInput,
  PreviewExitInput,
  FinalizePreparedOrderInput,
  FundingInput,
  OrderSigningRequest,
  GetPersistedOrderSnapshotInput,
  PreparedOrderDraft,
  PreparedOrderKind,
  PreviewOrderInput,
  PrepareExitInput,
  PrepareInvestInput,
  PrepareRebalanceInput,
  RebalancePreviewAssetSummary,
  RebalancePreviewLeg,
  RebalancePreviewResult,
  RebalancePreviewSkippedLeg,
  RebalancePreviewSkippedLegReason,
  SubmitDepositTxInput,
  UserChainType,
} from './orderLifecycle.types'

export { closeOpenInvestment } from './orderLifecycle.closeOpen'
export {
  cancelPreparedOrder,
  finalizePreparedDraft as finalizePreparedOrder,
} from './orderLifecycle.prepared'
export {
  buildSerializedExitCloseRequirementsFromHoldings,
  exitInvestmentOrder,
  prepareExitOrder,
  previewExitOrderForIntentsAccount,
  previewExitOrder,
} from './orderLifecycle.exit'
export {
  confirmOrder,
  prepareInvestOrder,
  previewOrder,
} from './orderLifecycle.invest'
export {
  prepareRebalanceOrder,
  previewRebalanceOrder,
} from './orderLifecycle.rebalance'
export {
  getPersistedOrderSnapshot,
  submitOrderDepositTx,
  syncOrderStatusFromProvider,
} from './orderLifecycle.status'

export async function preview(input: PreviewInput): Promise<PreviewResult> {
  if (input.kind === 'INVEST') {
    const { kind: _kind, ...investInput } = input
    return {
      kind: 'INVEST',
      quotePreview: await previewOrder(investInput),
    }
  }

  const { kind: _kind, ...exitInput } = input
  return {
    kind: 'EXIT',
    ...(await previewExitOrder(exitInput)),
  }
}
