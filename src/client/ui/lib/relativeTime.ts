import { useEffect, useState } from 'react'

export type RelativeTimeDirection = 'future' | 'past'
export type RelativeTimeValue = Date | string | null | undefined

function pluralize(value: number, unit: string) {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}

function formatRelativeSeconds(
  totalSeconds: number,
  direction: RelativeTimeDirection,
) {
  const suffix = direction === 'future' ? 'left' : 'ago'
  if (totalSeconds <= 0) return direction === 'future' ? 'expired' : 'just now'

  if (totalSeconds < 60) {
    return `${pluralize(totalSeconds, 'second')} ${suffix}`
  }

  if (totalSeconds < 3_600) {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    if (seconds === 0) return `${pluralize(minutes, 'minute')} ${suffix}`
    return `${pluralize(minutes, 'minute')} ${pluralize(seconds, 'second')} ${suffix}`
  }

  if (totalSeconds < 86_400) {
    const hours = Math.floor(totalSeconds / 3_600)
    const minutes = Math.floor((totalSeconds % 3_600) / 60)
    if (minutes === 0) return `${pluralize(hours, 'hour')} ${suffix}`
    return `${pluralize(hours, 'hour')} ${pluralize(minutes, 'minute')} ${suffix}`
  }

  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3_600)
  if (hours === 0) return `${pluralize(days, 'day')} ${suffix}`
  return `${pluralize(days, 'day')} ${pluralize(hours, 'hour')} ${suffix}`
}

export function parseRelativeTimeMs(value: RelativeTimeValue): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isNaN(ms) ? null : ms
  }

  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : parsed
}

export function formatRelativeFromNow(
  value: RelativeTimeValue,
  nowMs: number,
  direction: RelativeTimeDirection,
): string | null {
  if (value === null || value === undefined) return null

  const timestampMs = parseRelativeTimeMs(value)
  if (timestampMs === null) {
    return typeof value === 'string' ? value : null
  }

  const deltaMs =
    direction === 'future' ? timestampMs - nowMs : nowMs - timestampMs
  const totalSeconds = Math.max(0, Math.ceil(deltaMs / 1_000))
  return formatRelativeSeconds(totalSeconds, direction)
}

export function useRelativeNow({
  enabled = true,
  intervalMs = 1_000,
  resetKey,
  stopAtMs,
}: {
  enabled?: boolean
  intervalMs?: number
  resetKey?: unknown
  stopAtMs?: number
} = {}) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const shouldTick = enabled && (stopAtMs === undefined || nowMs < stopAtMs)

  useEffect(() => {
    setNowMs(Date.now())
  }, [resetKey])

  useEffect(() => {
    if (!shouldTick) return

    const timeoutId = window.setTimeout(() => {
      setNowMs(Date.now())
    }, intervalMs)

    return () => window.clearTimeout(timeoutId)
  }, [intervalMs, nowMs, shouldTick])

  return nowMs
}
