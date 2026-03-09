import { logger } from './logger'
import { SLOW_THRESHOLD_MS, extractServiceName } from './http-perf'

export class HTTPError extends Error {
  status: number
  statusText: string
  url: string
  bodyText?: string
  service: string
  correlationId?: string
  responseMessage?: string
  retryable: boolean

  constructor(args: {
    message: string
    status: number
    statusText: string
    url: string
    bodyText?: string
    service?: string
    correlationId?: string
    responseMessage?: string
    retryable?: boolean
  }) {
    super(args.message)
    this.name = 'HTTPError'
    this.status = args.status
    this.statusText = args.statusText
    this.url = args.url
    this.bodyText = args.bodyText
    this.service = args.service ?? extractServiceName(args.url)
    this.correlationId = args.correlationId
    this.responseMessage = args.responseMessage
    this.retryable =
      args.retryable ?? (args.status === 429 || args.status >= 500)
  }
}

function parseHttpErrorDetails(bodyText?: string): {
  message?: string
  correlationId?: string
} {
  if (!bodyText) return {}
  try {
    const parsed = JSON.parse(bodyText) as unknown
    if (!parsed || typeof parsed !== 'object') return {}

    const record = parsed as Record<string, unknown>
    const message = record.message
    const correlationId = record.correlationId

    const msgText = Array.isArray(message)
      ? message.filter((m): m is string => typeof m === 'string').join(', ')
      : typeof message === 'string'
        ? message
        : undefined

    return {
      message: msgText,
      correlationId:
        typeof correlationId === 'string' && correlationId
          ? correlationId
          : undefined,
    }
  } catch {
    return {}
  }
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  const { res, url } = await fetchWithHttpLogging(input, init)
  await throwIfNotOk(res, url)

  if (res.status === 204) {
    return undefined as T
  }

  return (await res.json()) as T
}

export async function fetchText(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<string> {
  const { res, url } = await fetchWithHttpLogging(input, init)
  await throwIfNotOk(res, url)
  return await res.text()
}

async function fetchWithHttpLogging(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<{ res: Response; url: string }> {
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

  return { res, url }
}

async function throwIfNotOk(res: Response, url: string): Promise<void> {
  if (!res.ok) {
    const bodyText = await safeReadText(res)
    const details = parseHttpErrorDetails(bodyText)
    const detailParts: Array<string> = []
    if (details.message) detailParts.push(details.message)
    if (details.correlationId) {
      detailParts.push(`correlationId=${details.correlationId}`)
    }
    const message = detailParts.length
      ? `HTTP ${res.status} ${res.statusText} for ${url}: ${detailParts.join(' ')}`
      : `HTTP ${res.status} ${res.statusText} for ${url}`
    throw new HTTPError({
      message,
      status: res.status,
      statusText: res.statusText,
      url,
      bodyText,
      correlationId: details.correlationId,
      responseMessage: details.message,
      service: extractServiceName(url),
      retryable: res.status === 429 || res.status >= 500,
    })
  }
}

async function safeReadText(res: Response): Promise<string | undefined> {
  try {
    return await res.text()
  } catch {
    return undefined
  }
}
