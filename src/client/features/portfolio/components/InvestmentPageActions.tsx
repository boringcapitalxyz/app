import { Link } from '@tanstack/react-router'

type InvestmentPageActionsProps = {
  bucketId: string
  bucketName: string
  canCopyBucket: boolean
  canRebalanceInvestment: boolean
  canCloseInvestment: boolean
  investmentActionBlockedReason: string | null
  isRebalanceSubmitting: boolean
  isCloseSubmitting: boolean
  onOpenRebalance: () => void
  onOpenClose: () => void
}

export function InvestmentPageActions(props: InvestmentPageActionsProps) {
  if (!props.canCopyBucket) {
    return <div className="flex justify-end" />
  }

  return (
    <div className="flex justify-end">
      <div className="flex flex-col items-end gap-2">
        <span className="inline-flex items-center gap-1">
          <Link
            to="/buckets/$id"
            params={{ id: props.bucketId }}
            className="t-btn t-btn-primary px-2 py-0.5 text-t9"
          >
            COPY
          </Link>
          {props.canRebalanceInvestment ? (
            <button
              type="button"
              className="t-btn px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Rebalance ${props.bucketName} position`}
              disabled={
                props.isRebalanceSubmitting ||
                Boolean(props.investmentActionBlockedReason)
              }
              onClick={props.onOpenRebalance}
            >
              REBALANCE
            </button>
          ) : null}
          {props.canCloseInvestment ? (
            <button
              type="button"
              className="t-btn t-btn-danger px-3 py-1 text-t10 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Exit ${props.bucketName} position`}
              disabled={
                props.isCloseSubmitting ||
                Boolean(props.investmentActionBlockedReason)
              }
              onClick={props.onOpenClose}
            >
              CLOSE
            </button>
          ) : null}
        </span>
        {props.investmentActionBlockedReason ? (
          <div className="text-right text-t9 text-muted">
            {props.investmentActionBlockedReason}
          </div>
        ) : null}
      </div>
    </div>
  )
}
