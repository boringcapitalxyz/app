import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { URL } from 'node:url'

type JsonRecord = Record<string, unknown>

type JsonRpcRequest = {
  jsonrpc?: string
  id?: string
  method?: string
  params?: unknown
}

const host = process.env.SOLVER_RELAY_MOCK_HOST ?? '127.0.0.1'
const port = Number(process.env.SOLVER_RELAY_MOCK_PORT ?? 5757)

function toJson(res: http.ServerResponse, body: unknown, status = 200) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

async function readJson(req: http.IncomingMessage): Promise<JsonRecord> {
  const chunks: Array<Buffer> = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== 'object') return {}
  return parsed as JsonRecord
}

function responseOk(id: string, result: unknown) {
  return { jsonrpc: '2.0', id, result }
}

function responseError(id: string, message: string) {
  return { jsonrpc: '2.0', id, error: { code: -1, message } }
}

function handleRpcMethod(method: string, params: unknown) {
  if (method === 'publish_intents') {
    const intent_hashes = [`mock-intent:${randomUUID()}`]
    return { status: 'OK', intent_hashes }
  }

  if (method === 'publish_intent') {
    const intent_hash = `mock-intent:${randomUUID()}`
    return { status: 'OK', intent_hash }
  }

  if (method === 'get_status') {
    const intent_hash = (params as any)?.intent_hash ?? 'mock-intent'
    return { status: 'PENDING', intent_hash }
  }

  if (method === 'quote') {
    return { status: 'FAILED', reason: 'mock server does not implement quote' }
  }

  return null
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`)

    if (req.method === 'GET' && url.pathname === '/health') {
      return toJson(res, { ok: true })
    }

    if (req.method !== 'POST' || url.pathname !== '/rpc') {
      res.statusCode = 404
      res.end('Not found')
      return
    }

    const body = (await readJson(req)) as JsonRpcRequest
    const id = typeof body.id === 'string' ? body.id : 'dontcare'
    const method = typeof body.method === 'string' ? body.method : ''
    const params = Array.isArray(body.params)
      ? (body.params[0] as unknown)
      : body.params

    const result = handleRpcMethod(method, params)
    if (!result) {
      return toJson(
        res,
        responseError(id, `Unsupported rpc method: ${method}`),
        400,
      )
    }

    return toJson(res, responseOk(id, result))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return toJson(
      res,
      responseError('dontcare', `Solver relay mock error: ${message}`),
      500,
    )
  }
})

server.listen(port, host, () => {
  console.log(`[solver-relay-mock] listening on http://${host}:${port}`)
})

process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
})
process.on('SIGINT', () => {
  server.close(() => process.exit(0))
})
