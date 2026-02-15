import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { loadDotenv } from './scripts/db/env'

afterEach(() => {
  cleanup()
})

if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverMock {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  globalThis.ResizeObserver = ResizeObserverMock as typeof ResizeObserver
}

function stripOptionsParam(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl)
    url.searchParams.delete('options')
    return url.toString()
  } catch {
    return databaseUrl
      .replace(/\?options=[^&]*&/g, '?')
      .replace(/&options=[^&]*/g, '')
      .replace(/\?options=[^&]*/g, '')
      .replace(/\?$/g, '')
  }
}

// Ensure the ephemeral DB helper always has a stable base URL even when tests
// override APP_DATABASE_URL with schema-scoped URLs (options=-c search_path=...).
loadDotenv()

if (!process.env.TEST_DATABASE_BASE_URL) {
  const raw = process.env.APP_DATABASE_URL
  if (raw?.trim()) {
    process.env.TEST_DATABASE_BASE_URL = stripOptionsParam(raw)
  }
}
