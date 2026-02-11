import { useEffect, useMemo, useState } from 'react'

function pluralize(value: number, unit: string) {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

function formatTimeLeft(totalSeconds: number) {
  if (totalSeconds <= 0) return 'expired'

  if (totalSeconds < 60) {
    return `${pluralize(totalSeconds, 'second')} left`
  }

  if (totalSeconds < 3_600) {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    if (seconds === 0) return `${pluralize(minutes, 'minute')} left`
    return `${pluralize(minutes, 'minute')} ${pluralize(seconds, 'second')} left`
  }

  if (totalSeconds < 86_400) {
    const hours = Math.floor(totalSeconds / 3_600)
    const minutes = Math.floor((totalSeconds % 3_600) / 60)
    if (minutes === 0) return `${pluralize(hours, 'hour')} left`
    return `${pluralize(hours, 'hour')} ${pluralize(minutes, 'minute')} left`
  }

  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3_600)
  if (hours === 0) return `${pluralize(days, 'day')} left`
  return `${pluralize(days, 'day')} ${pluralize(hours, 'hour')} left`
}

export function useRelativeDeadline(deadline: string | null) {
  const [nowMs, setNowMs] = useState(() => Date.now())

  const deadlineMs = useMemo(() => {
    if (!deadline) return null
    const parsed = Date.parse(deadline)
    return Number.isNaN(parsed) ? null : parsed
  }, [deadline])

  useEffect(() => {
    setNowMs(Date.now())
  }, [deadlineMs])

  useEffect(() => {
    if (deadlineMs === null) return
    if (nowMs >= deadlineMs) return

    const timeoutId = window.setTimeout(() => {
      setNowMs(Date.now())
    }, 1_000)

    return () => window.clearTimeout(timeoutId)
  }, [deadlineMs, nowMs])

  return useMemo(() => {
    if (!deadline) return null
    if (deadlineMs === null) return deadline
    const totalSeconds = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1_000))
    return formatTimeLeft(totalSeconds)
  }, [deadline, deadlineMs, nowMs])
}
