import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { URL } from 'node:url'

type JsonRecord = Record<string, unknown>

type OneClickMockToken = {
  assetId: string
  decimals: number
  blockchain: string
  symbol: string
  price: number
  priceUpdatedAt: string
  contractAddress?: string
}

const host = process.env.ONECLICK_MOCK_HOST ?? '127.0.0.1'
const port = Number(process.env.ONECLICK_MOCK_PORT ?? 3737)

function nowIso() {
  return new Date().toISOString()
}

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

function randomHexAddress(): string {
  const id = randomUUID().replaceAll('-', '')
  return `0x${id.slice(0, 40).padEnd(40, '0')}`
}

const tokens: Array<OneClickMockToken> = [
  {
    assetId: '1cs_v1:eth:erc20:0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'eth',
    contractAddress: '0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: '1cs_v1:eth:erc20:0xdAC17F958D2ee523a2206206994597C13D831ec7',
    symbol: 'USDT',
    decimals: 6,
    blockchain: 'eth',
    contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: '1cs_v1:sol:spl:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'sol',
    contractAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: '1cs_v1:sol:spl:Es9vMFrzaCERdT7abzZqkEw8YJf3oD7a9hJcTzZp9pW',
    symbol: 'USDT',
    decimals: 6,
    blockchain: 'sol',
    contractAddress: 'Es9vMFrzaCERdT7abzZqkEw8YJf3oD7a9hJcTzZp9pW',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: 'nep141:usdc.omft.near',
    symbol: 'USDC',
    decimals: 6,
    blockchain: 'near',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: 'nep141:usdt.tether-token.near',
    symbol: 'USDT',
    decimals: 6,
    blockchain: 'near',
    price: 1,
    priceUpdatedAt: nowIso(),
  },
  {
    assetId: 'nep141:wrap.near',
    symbol: 'wNEAR',
    decimals: 24,
    blockchain: 'near',
    price: 3,
    priceUpdatedAt: nowIso(),
  },
]

const statusByDepositAddress = new Map<
  string,
  { status: string; updatedAt: string; swapDetails?: JsonRecord }
>()

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`)
    const pathname = url.pathname

    if (req.method === 'GET' && pathname === '/v0/tokens') {
      return toJson(res, tokens)
    }

    if (req.method === 'POST' && pathname === '/v0/quote') {
      const body = await readJson(req)
      const dry = Boolean(body.dry)
      const amount = typeof body.amount === 'string' ? body.amount : '0'
      const depositType =
        typeof body.depositType === 'string' ? body.depositType : 'INTENTS'
      const originAsset =
        typeof body.originAsset === 'string' ? body.originAsset : ''

      const depositAddress = (() => {
        if (dry) return undefined
        if (/^1cs_v1:sol:/i.test(originAsset)) {
          return '11111111111111111111111111111111'
        }
        if (/^1cs_v1:/i.test(originAsset)) {
          return randomHexAddress()
        }
        if (/^nep141:/i.test(originAsset) || originAsset === 'near') {
          return 'demo-deposit.near'
        }
        return depositType === 'ORIGIN_CHAIN'
          ? randomHexAddress()
          : 'demo-deposit.near'
      })()

      if (depositAddress) {
        statusByDepositAddress.set(depositAddress, {
          status: 'PENDING_DEPOSIT',
          updatedAt: nowIso(),
        })
      }

      return toJson(res, {
        correlationId: randomUUID(),
        timestamp: nowIso(),
        signature: 'mock-signature',
        quote: {
          ...(depositAddress ? { depositAddress } : {}),
          ...(depositAddress && !dry
            ? { depositMemo: `mock:${randomUUID()}` }
            : {}),
          amountIn: amount,
          amountInFormatted: amount,
          amountInUsd: '0',
          minAmountIn: amount,
          amountOut: amount,
          amountOutFormatted: amount,
          amountOutUsd: '0',
          minAmountOut: amount,
          timeEstimate: 0,
        },
      })
    }

    if (req.method === 'GET' && pathname === '/v0/status') {
      const depositAddress = url.searchParams.get('depositAddress') ?? ''
      const existing = statusByDepositAddress.get(depositAddress)
      if (existing) return toJson(res, existing)

      return toJson(res, { status: 'PENDING_DEPOSIT', updatedAt: nowIso() })
    }

    if (req.method === 'POST' && pathname === '/__mock/status') {
      const body = await readJson(req)
      const depositAddress =
        typeof body.depositAddress === 'string' ? body.depositAddress : ''
      const status = typeof body.status === 'string' ? body.status : ''
      const swapDetails =
        body.swapDetails && typeof body.swapDetails === 'object'
          ? (body.swapDetails as JsonRecord)
          : undefined

      if (!depositAddress || !status) {
        return toJson(
          res,
          { error: 'depositAddress and status are required' },
          400,
        )
      }

      const next = {
        status,
        updatedAt: nowIso(),
        ...(swapDetails ? { swapDetails } : {}),
      }
      statusByDepositAddress.set(depositAddress, next)
      return toJson(res, { ok: true, ...next })
    }

    if (req.method === 'POST' && pathname === '/v0/deposit/submit') {
      const body = await readJson(req)
      const depositAddress =
        typeof body.depositAddress === 'string' ? body.depositAddress : ''

      if (depositAddress) {
        statusByDepositAddress.set(depositAddress, {
          status: 'PROCESSING',
          updatedAt: nowIso(),
        })
      }

      return toJson(res, { ok: true })
    }

    res.statusCode = 404
    res.end('Not found')
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return toJson(res, { error: message }, 500)
  }
})

server.listen(port, host, () => {
  console.log(`[oneclick-mock] listening on http://${host}:${port}`)
})

process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
})
process.on('SIGINT', () => {
  server.close(() => process.exit(0))
})
