import { getServerEnv } from '../env'
import { jsonRpcCall } from './jsonRpc'

async function callFastNearJsonRpc(
  url: string,
  method: string,
  params?: unknown,
) {
  return await jsonRpcCall({
    url,
    method,
    params,
    errorPrefix: 'NEAR RPC',
  })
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
  return callFastNearJsonRpc(mainnet, method, params)
}

export async function fastNearArchivalRpc(method: string, params?: unknown) {
  const { archival } = getFastNearRpcUrls()
  if (!archival) {
    throw new Error('Missing `FASTNEAR_ARCHIVAL_RPC_URL` (set it in app/.env)')
  }
  return callFastNearJsonRpc(archival, method, params)
}
