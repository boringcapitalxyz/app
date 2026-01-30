import { logger } from './logger'
import { SLOW_THRESHOLD_MS, extractServiceName } from './http-perf'

export class HTTPError extends Error {
  status: number
  statusText: string
  url: string
  bodyText?: string

  constructor(args: {
    message: string
    status: number
    statusText: string
    url: string
    bodyText?: string
  }) {
    super(args.message)
    this.name = 'HTTPError'
    this.status = args.status
    this.statusText = args.statusText
    this.url = args.url
    this.bodyText = args.bodyText
  }
}

function formatHttpErrorDetails(bodyText?: string): string | undefined {
  if (!bodyText) return undefined
  try {
    const parsed = JSON.parse(bodyText) as unknown
    if (!parsed || typeof parsed !== 'object') return undefined

    const record = parsed as Record<string, unknown>
    const message = record.message
    const correlationId = record.correlationId

    const msgText = Array.isArray(message)
      ? message.filter((m): m is string => typeof m === 'string').join(', ')
      : typeof message === 'string'
        ? message
        : undefined

    const parts: Array<string> = []
    if (msgText) parts.push(msgText)
    if (typeof correlationId === 'string' && correlationId) {
      parts.push(`correlationId=${correlationId}`)
    }

    return parts.length ? parts.join(' ') : undefined
  } catch {
    return undefined
  }
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  const url = typeof input === 'string' ? input : input.toString()
  const method = init?.method ?? 'GET'
  const service = extractServiceName(url)
  const start = performance.now()

  let res: Response
  try {
    res = await fetch(input, init)
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start)
    logger.error({
      event: 'http_request',
      service,
      method,
      url,
      latencyMs,
      error: err instanceof Error ? err.message : String(err),
    })
    throw err
  }

  const latencyMs = Math.round(performance.now() - start)
  const slow = latencyMs > SLOW_THRESHOLD_MS
  const logFn = slow ? logger.warn.bind(logger) : logger.info.bind(logger)

  logFn({
    event: 'http_request',
    service,
    method,
    url,
    status: res.status,
    latencyMs,
    slow,
  })

  if (!res.ok) {
    const bodyText = await safeReadText(res)
    const details = formatHttpErrorDetails(bodyText)
    const message = details
      ? `HTTP ${res.status} ${res.statusText} for ${url}: ${details}`
      : `HTTP ${res.status} ${res.statusText} for ${url}`
    throw new HTTPError({
      message,
      status: res.status,
      statusText: res.statusText,
      url,
      bodyText,
    })
  }

  if (res.status === 204) {
    return undefined as T
  }

  return (await res.json()) as T
}

export async function fetchText(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<string> {
  const url = typeof input === 'string' ? input : input.toString()
  const method = init?.method ?? 'GET'
  const service = extractServiceName(url)
  const start = performance.now()

  let res: Response
  try {
    res = await fetch(input, init)
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start)
    logger.error({
      event: 'http_request',
      service,
      method,
      url,
      latencyMs,
      error: err instanceof Error ? err.message : String(err),
    })
    throw err
  }

  const latencyMs = Math.round(performance.now() - start)
  const slow = latencyMs > SLOW_THRESHOLD_MS
  const logFn = slow ? logger.warn.bind(logger) : logger.info.bind(logger)

  logFn({
    event: 'http_request',
    service,
    method,
    url,
    status: res.status,
    latencyMs,
    slow,
  })

  if (!res.ok) {
    const bodyText = await safeReadText(res)
    const details = formatHttpErrorDetails(bodyText)
    const message = details
      ? `HTTP ${res.status} ${res.statusText} for ${url}: ${details}`
      : `HTTP ${res.status} ${res.statusText} for ${url}`
    throw new HTTPError({
      message,
      status: res.status,
      statusText: res.statusText,
      url,
      bodyText,
    })
  }

  return await res.text()
}

async function safeReadText(res: Response): Promise<string | undefined> {
  try {
    return await res.text()
  } catch {
    return undefined
  }
}
