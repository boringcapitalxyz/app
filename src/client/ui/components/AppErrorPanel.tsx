import { presentAppError } from '@/client/ui/state/errorPresenter'

export function AppErrorPanel(props: { error: unknown; className?: string }) {
  const { message, requestId, retryable, fieldErrors } = presentAppError(
    props.error,
  )
  const className = ['t-panel', 'space-y-1', 'text-t10', props.className]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={className}>
      <div>
        <span className="font-bold">Error:</span> {message}
      </div>
      {retryable ? (
        <div className="mt-1 text-t9 text-muted">
          You can retry this request.
        </div>
      ) : null}
      {requestId ? (
        <div className="mt-1 text-t9 text-muted">Request: {requestId}</div>
      ) : null}
      {fieldErrors.length > 0 ? (
        <div className="mt-2 border-t border-ink pt-2 text-t9 text-muted">
          <div className="font-bold text-ink">Fields</div>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {fieldErrors.map((fieldError, index) => (
              <li
                key={`${fieldError.field}:${fieldError.machine.reason}:${index}`}
              >
                <span className="font-bold text-ink">{fieldError.field}</span>:{' '}
                {fieldError.user.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
