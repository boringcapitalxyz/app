import { getServerEnv } from '../env'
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
    throw new Error(`NEAR RPC error ${res.error.code}: ${res.error.message}`)
  }

  return res.result
}

export function getFastNearRpcUrls() {
  const env = getServerEnv()
  return {
    mainnet: env.FASTNEAR_MAINNET_RPC_URL,
    archival: env.FASTNEAR_ARCHIVAL_RPC_URL,
  }
}

export async function fastNearMainnetRpc(method: string, params?: unknown) {
  const { mainnet } = getFastNearRpcUrls()
  if (!mainnet) {
    throw new Error('Missing `FASTNEAR_MAINNET_RPC_URL` (set it in app/.env)')
  }
  return jsonRpcCall(mainnet, method, params)
}

export async function fastNearArchivalRpc(method: string, params?: unknown) {
  const { archival } = getFastNearRpcUrls()
  if (!archival) {
    throw new Error('Missing `FASTNEAR_ARCHIVAL_RPC_URL` (set it in app/.env)')
  }
  return jsonRpcCall(archival, method, params)
}
