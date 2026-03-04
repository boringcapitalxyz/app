import { getServerEnv } from '@/server/env'

export const DEFAULT_SOLVER_RELAY_UPSTREAM_BASE_URL =
  'https://near-intents.org/api/solver_relay/'
const SOLVER_RELAY_PROXY_PATH = '/api/solver_relay/'

export function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`
}

export function getSolverRelayUpstreamBaseUrl(): string {
  const env = getServerEnv()
  return normalizeBaseUrl(
    env.SOLVER_RELAY_BASE_URL ?? DEFAULT_SOLVER_RELAY_UPSTREAM_BASE_URL,
  )
}

export function getSolverRelayProxyBaseUrl(): string {
  const env = getServerEnv()

  if (env.APP_PUBLIC_BASE_URL) {
    return new URL(
      SOLVER_RELAY_PROXY_PATH,
      normalizeBaseUrl(env.APP_PUBLIC_BASE_URL),
    ).toString()
  }

  return getSolverRelayUpstreamBaseUrl()
}

export function getSolverRelayApiKey(): string | undefined {
  const env = getServerEnv()
  return env.SOLVER_RELAY_API_KEY ?? env.ONECLICK_API_KEY ?? undefined
}

export function getSolverRelayRpcUrl(args?: {
  method?: string | null
}): string {
  const method = args?.method?.trim()
  const url = new URL('rpc', getSolverRelayUpstreamBaseUrl())
  if (method) {
    url.searchParams.set('method', method)
  }
  return url.toString()
}
