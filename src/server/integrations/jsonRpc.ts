import { fetchJson } from '../lib/http'

type JsonRpcRequest = {
  jsonrpc: '2.0'
  id: string
  method: string
  params?: unknown
}

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string; result: unknown }
  | {
      jsonrpc: '2.0'
      id: string
      error: { code: number; message: string; data?: unknown }
    }

export type JsonRpcErrorPayload = {
  code: number
  message: string
  data?: unknown
}

export async function jsonRpcCall(args: {
  url: string
  method: string
  params?: unknown
  mapError?: (error: JsonRpcErrorPayload) => Error
  errorPrefix?: string
}): Promise<unknown> {
  const req: JsonRpcRequest = {
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method: args.method,
    params: args.params,
  }

  const res = await fetchJson<JsonRpcResponse>(args.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  })

  if ('error' in res) {
    const error = {
      code: res.error.code,
      message: res.error.message,
      data: res.error.data,
    }
    if (args.mapError) throw args.mapError(error)
    const prefix = args.errorPrefix ?? 'JSON-RPC'
    throw new Error(`${prefix} error ${error.code}: ${error.message}`)
  }

  return res.result
}
