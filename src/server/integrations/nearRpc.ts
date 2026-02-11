import { getServerEnv } from '../env'
import { jsonRpcCall } from './jsonRpc'

const DEFAULT_NEAR_MAINNET_RPC_URL = 'https://rpc.mainnet.near.org'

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

async function callNearJsonRpc(url: string, method: string, params?: unknown) {
  return await jsonRpcCall({
    url,
    method,
    params,
    mapError: (error) =>
      new NearRpcError({
        code: error.code,
        message: error.message,
        data: error.data,
      }),
  })
}

export async function nearMainnetRpc(method: string, params?: unknown) {
  return callNearJsonRpc(getNearMainnetRpcUrl(), method, params)
}
