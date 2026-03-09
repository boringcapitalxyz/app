import { presentAppError } from '@/client/ui/state/errorPresenter'

export function AppErrorPanel(props: { error: unknown; className?: string }) {
  const error = presentAppError(props.error)
  const className = props.className
    ? `${props.className} t-panel text-t10`
    : 't-panel text-t10'

  return (
    <div className={className}>
      <div>
        <span className="font-bold">Error:</span> {error.message}
      </div>
      {error.requestId ? (
        <div className="mt-1 text-t9 text-muted">
          Request: {error.requestId}
        </div>
      ) : null}
    </div>
  )
}
