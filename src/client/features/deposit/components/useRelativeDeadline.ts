import { useMemo } from 'react'

import {
  formatRelativeFromNow,
  parseRelativeTimeMs,
  useRelativeNow,
} from '@/client/ui/lib/relativeTime'

export function useRelativeDeadline(deadline: string | null) {
  const deadlineMs = useMemo(() => parseRelativeTimeMs(deadline), [deadline])
  const nowMs = useRelativeNow({
    enabled: deadlineMs !== null && Date.now() < deadlineMs,
    resetKey: deadlineMs,
  })

  return useMemo(() => {
    return formatRelativeFromNow(deadline, nowMs, 'future')
  }, [deadline, nowMs])
}
