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

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(input, init)
  const url = typeof input === 'string' ? input : input.toString()

  if (!res.ok) {
    const bodyText = await safeReadText(res)
    throw new HTTPError({
      message: `HTTP ${res.status} ${res.statusText} for ${url}`,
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
  const res = await fetch(input, init)
  const url = typeof input === 'string' ? input : input.toString()

  if (!res.ok) {
    const bodyText = await safeReadText(res)
    throw new HTTPError({
      message: `HTTP ${res.status} ${res.statusText} for ${url}`,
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
