import { getServerEnv } from '../env'
import { fetchJson } from '../lib/http'

const DEFAULT_NEAR_MAINNET_RPC_URL = 'https://rpc.mainnet.near.org'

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

export class NearRpcError extends Error {
  code: number
  data?: unknown

  constructor(args: { code: number; message: string; data?: unknown }) {
    super(args.message)
    this.name = 'NearRpcError'
    this.code = args.code
    this.data = args.data
  }
}

function getNearMainnetRpcUrl(): string {
  const env = getServerEnv()
  return env.FASTNEAR_MAINNET_RPC_URL ?? DEFAULT_NEAR_MAINNET_RPC_URL
}

async function jsonRpcCall(url: string, method: string, params?: unknown) {
  const req: JsonRpcRequest = {
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method,
    params,
  }

  const res = await fetchJson<JsonRpcResponse>(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  })

  if ('error' in res) {
    throw new NearRpcError({
      code: res.error.code,
      message: res.error.message,
      data: res.error.data,
    })
  }

  return res.result
}

export async function nearMainnetRpc(method: string, params?: unknown) {
  return jsonRpcCall(getNearMainnetRpcUrl(), method, params)
}
