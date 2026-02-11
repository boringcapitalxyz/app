import { createFileRoute } from '@tanstack/react-router'

import { DEFAULT_SOLANA_RPC_ENDPOINT } from '@/client/env'
import { getServerEnv } from '@/server/env'

async function handler({ request }: { request: Request }): Promise<Response> {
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
    getServerEnv().SOLANA_RPC_ENDPOINT || DEFAULT_SOLANA_RPC_ENDPOINT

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
