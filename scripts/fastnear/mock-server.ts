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

const host = process.env.FASTNEAR_MOCK_HOST ?? '127.0.0.1'
const port = Number(process.env.FASTNEAR_MOCK_PORT ?? 3949)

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

function jsonBytes(value: unknown): Array<number> {
  return Array.from(Buffer.from(JSON.stringify(value), 'utf8'))
}

function responseOk(id: string, result: unknown) {
  return { jsonrpc: '2.0', id, result }
}

function responseError(id: string, message: string) {
  return { jsonrpc: '2.0', id, error: { code: -1, message } }
}

const defaultBalance = process.env.FASTNEAR_MOCK_BALANCE ?? '1000000000000'

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`)

    if (req.method === 'GET' && url.pathname === '/health') {
      return toJson(res, { ok: true })
    }

    if (req.method !== 'POST') {
      res.statusCode = 404
      res.end('Not found')
      return
    }

    const body = (await readJson(req)) as JsonRpcRequest
    const id = typeof body.id === 'string' ? body.id : randomUUID()
    const method = typeof body.method === 'string' ? body.method : ''

    if (method !== 'query') {
      return toJson(
        res,
        responseError(id, `Unsupported method: ${method}`),
        400,
      )
    }

    const params = body.params as any
    const requestType =
      typeof params?.request_type === 'string' ? params.request_type : ''

    if (requestType === 'view_account') {
      return toJson(res, responseOk(id, { amount: '0' }))
    }

    if (requestType === 'call_function') {
      const methodName =
        typeof params?.method_name === 'string' ? params.method_name : ''

      if (methodName === 'mt_balance_of' || methodName === 'ft_balance_of') {
        return toJson(
          res,
          responseOk(id, { result: jsonBytes(defaultBalance) }),
        )
      }

      return toJson(res, responseOk(id, { result: jsonBytes('0') }))
    }

    return toJson(res, responseOk(id, {}))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return toJson(
      res,
      responseError(randomUUID(), `FASTNEAR mock error: ${message}`),
      500,
    )
  }
})

server.listen(port, host, () => {
  console.log(`[fastnear-mock] listening on http://${host}:${port}`)
})

process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
})
process.on('SIGINT', () => {
  server.close(() => process.exit(0))
})
