import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_SOLVER_RELAY_UPSTREAM_BASE_URL,
  getSolverRelayApiKey,
  getSolverRelayProxyBaseUrl,
  getSolverRelayRpcUrl,
  getSolverRelayUpstreamBaseUrl,
  normalizeBaseUrl,
} from './solverRelay'
import { resetServerEnvForTests } from '@/server/env'

const ORIGINAL_ENV = {
  APP_PUBLIC_BASE_URL: process.env.APP_PUBLIC_BASE_URL,
  ONECLICK_API_KEY: process.env.ONECLICK_API_KEY,
  SOLVER_RELAY_API_KEY: process.env.SOLVER_RELAY_API_KEY,
  SOLVER_RELAY_BASE_URL: process.env.SOLVER_RELAY_BASE_URL,
}

function restoreEnv(): void {
  const entries = Object.entries(ORIGINAL_ENV) as Array<
    [keyof typeof ORIGINAL_ENV, string | undefined]
  >
  for (const [key, value] of entries) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

afterEach(() => {
  restoreEnv()
  resetServerEnvForTests()
})

describe('solverRelay integration helpers', () => {
  it('normalizes trailing slash for base URLs', () => {
    expect(normalizeBaseUrl('https://example.com/path')).toBe(
      'https://example.com/path/',
    )
    expect(normalizeBaseUrl('https://example.com/path/')).toBe(
      'https://example.com/path/',
    )
  })

  it('uses APP_PUBLIC_BASE_URL for app-local proxy target', () => {
    process.env.APP_PUBLIC_BASE_URL = 'https://bucket.example'
    delete process.env.SOLVER_RELAY_BASE_URL
    resetServerEnvForTests()

    expect(getSolverRelayProxyBaseUrl()).toBe(
      'https://bucket.example/api/solver_relay/',
    )
  })

  it('falls back to configured upstream when APP_PUBLIC_BASE_URL is absent', () => {
    delete process.env.APP_PUBLIC_BASE_URL
    process.env.SOLVER_RELAY_BASE_URL = 'https://upstream.example'
    resetServerEnvForTests()

    expect(getSolverRelayUpstreamBaseUrl()).toBe('https://upstream.example/')
    expect(getSolverRelayProxyBaseUrl()).toBe('https://upstream.example/')
  })

  it('uses near-intents proxy as default upstream when env is unset', () => {
    delete process.env.APP_PUBLIC_BASE_URL
    delete process.env.SOLVER_RELAY_BASE_URL
    resetServerEnvForTests()

    expect(getSolverRelayUpstreamBaseUrl()).toBe(
      DEFAULT_SOLVER_RELAY_UPSTREAM_BASE_URL,
    )
  })

  it('prefers SOLVER_RELAY_API_KEY and falls back to ONECLICK_API_KEY', () => {
    process.env.ONECLICK_API_KEY = 'oneclick-key'
    delete process.env.SOLVER_RELAY_API_KEY
    resetServerEnvForTests()
    expect(getSolverRelayApiKey()).toBe('oneclick-key')

    process.env.SOLVER_RELAY_API_KEY = 'solver-key'
    resetServerEnvForTests()
    expect(getSolverRelayApiKey()).toBe('solver-key')
  })

  it('builds rpc url with method query param', () => {
    process.env.SOLVER_RELAY_BASE_URL =
      'https://upstream.example/api/solver_relay'
    resetServerEnvForTests()

    expect(getSolverRelayRpcUrl({ method: 'quote' })).toBe(
      'https://upstream.example/api/solver_relay/rpc?method=quote',
    )
  })
})
