import { createFileRoute } from '@tanstack/react-router'

import { DEFAULT_SOLANA_RPC_ENDPOINT, getClientEnv } from '@/client/env'

function gateMainnetE2e(): Response | null {
  if (import.meta.env.MODE !== 'e2e-mainnet') {
    return new Response('Not found', { status: 404 })
  }

  if ((process.env.E2E_MAINNET_ACK ?? '').trim() !== '1') {
    return new Response('Forbidden', { status: 403 })
  }

  return null
}

async function handler({ request }: { request: Request }): Promise<Response> {
  const gate = gateMainnetE2e()
  if (gate) return gate

  if (request.method !== 'POST') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { allow: 'POST' },
    })
  }

  const body = await request.text()
  if (!body) {
    return new Response('Missing JSON-RPC body', { status: 400 })
  }

  try {
    JSON.parse(body)
  } catch {
    return new Response('Invalid JSON-RPC body', { status: 400 })
  }

  const upstream =
    getClientEnv().VITE_SOLANA_RPC_ENDPOINT || DEFAULT_SOLANA_RPC_ENDPOINT

  const res = await fetch(upstream, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })

  const text = await res.text()
  const contentType = res.headers.get('content-type') || 'application/json'

  return new Response(text, {
    status: res.status,
    headers: {
      'content-type': contentType,
      'cache-control': 'no-store',
    },
  })
}

export const Route = createFileRoute('/api/solana-rpc')({
  server: {
    handlers: {
      POST: handler,
    },
  },
})
