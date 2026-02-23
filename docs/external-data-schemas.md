# External Data Schemas (for DB Redesign)

This file consolidates the external payload formats currently consumed by the app and/or persisted into app Postgres.

## Sources in Use

- 1Click API (`/v0/tokens`, `/v0/quote`, `/v0/status`, `/v0/deposit/submit`)
- CoinGecko API (`/coins/{id}`, `/coins/{id}/market_chart`, `/coins/markets`, `/search`, `/asset_platforms`)
- NEAR/FastNear JSON-RPC (`query`, `tx`, `block`)
- BigQuery table (`<dataProject>.<dataset>.quotes`)
- Stooq CSV (`https://stooq.com/q/d/l/`)
- Solver Relay publish API

## External Identifier Formats

```ts
// Token ids used in 1Click and app domain
// examples: nep141:usdt.tether-token.near, nep245:v2_1.omni.hot.tg:10_359RPS...
type IntentsTokenId =
  | `nep141:${string}`
  | `nep245:${string}:${string}`
  | `1cs_v1:${string}:${string}:${string}`
  | string
```

```ts
// Chain slugs normalized in app logic
type NormalizedChainSlug =
  | 'near'
  | 'sol'
  | 'eth'
  | 'base'
  | 'arb'
  | 'op'
  | 'bsc'
  | 'pol'
  | 'avax'
  | 'gnosis'
  | string
```

## 1Click Schemas

### Token list response (`GET /v0/tokens`)

```ts
type OneClickTokenResponse = {
  assetId: string
  decimals: number
  blockchain: string
  symbol: string
  price: number
  priceUpdatedAt: string
  contractAddress?: string
}
```

### Quote request body (`POST /v0/quote`)

Runtime uses two request variants:

- Order flows (`orders.preview`, `orders.prepareInvest`, `orders.prepareExit`; legacy aliases: `orders.confirm`, `orders.exitInvestment`) always send `swapType: 'EXACT_INPUT'`.
- Deposit flow (`deposit.quote`) sends `swapType: 'EXACT_INPUT'` when explicit amount is provided, else `swapType: 'FLEX_INPUT'`.

```ts
type OneClickAppFee = { recipient: string; fee: number }

type OneClickQuoteRequest = {
  dry: boolean
  depositMode: 'SIMPLE'
  swapType: 'EXACT_INPUT' | 'FLEX_INPUT'
  slippageTolerance: number
  originAsset: string
  depositType: 'INTENTS' | 'ORIGIN_CHAIN'
  destinationAsset: string
  amount: string // integer base units
  refundTo: string
  refundType: 'INTENTS' | 'ORIGIN_CHAIN'
  recipient: string
  recipientType: 'INTENTS'
  deadline: string // ISO datetime
  referral: string
  appFees?: Array<OneClickAppFee>
  quoteWaitingTimeMs: number
}
```

### Quote response (`POST /v0/quote`)

```ts
type OneClickQuote = {
  depositAddress?: string
  depositMemo?: string
  amountIn: string
  amountInFormatted: string
  amountInUsd: string
  minAmountIn?: string
  amountOut: string
  amountOutFormatted: string
  amountOutUsd: string
  minAmountOut?: string
  timeEstimate: number
  // plus passthrough fields from provider
  [k: string]: unknown
}

type OneClickQuoteResponse = {
  correlationId: string
  timestamp: string
  signature: string
  quote: OneClickQuote
  // plus passthrough fields from provider
  [k: string]: unknown
}
```

### Status query + response (`GET /v0/status`)

```ts
type OneClickStatusParams = {
  depositAddress: string
  depositMemo?: string
}

type OneClickTxHash = {
  hash: string
  explorerUrl?: string // empty string/null normalized to missing
  [k: string]: unknown
}

type OneClickSwapDetails = {
  amountIn?: string
  amountInFormatted?: string
  amountOut?: string
  amountOutFormatted?: string
  slippage?: number
  intentHashes?: Array<string>
  nearTxHashes?: Array<string>
  originChainTxHashes?: Array<OneClickTxHash>
  destinationChainTxHashes?: Array<OneClickTxHash>
  refundedAmount?: string
  refundReason?: string
  depositedAmount?: string
  [k: string]: unknown
}

type OneClickStatusResponse = {
  correlationId?: string
  status: string
  updatedAt: string
  swapDetails?: OneClickSwapDetails
  [k: string]: unknown
}
```

### Deposit submit (`POST /v0/deposit/submit`)

```ts
type OneClickSubmitDepositTxRequest = {
  txHash: string
  depositAddress: string
  nearSenderAccount: string
  memo?: string
}

type OneClickSubmitDepositTxResponse = unknown
```

## CoinGecko Schemas

### Market chart (`GET /coins/{id}/market_chart`)

```ts
type CoinGeckoMarketChartResponse = {
  prices: Array<[timestampMs: number, priceUsd: number]>
}
```

### Coin metadata (`GET /coins/{id}`)

```ts
type CoinGeckoCoinResponse = {
  id: string
  symbol: string
  name: string
}
```

### Markets list (`GET /coins/markets`)

```ts
type CoinGeckoMarketsRow = {
  id: string
  current_price: number
  price_change_24h?: number | null
  price_change_percentage_1h_in_currency?: number | null
  price_change_percentage_24h_in_currency?: number | null
  price_change_percentage_7d_in_currency?: number | null
}
```

### Simple price (`GET /simple/price`)

```ts
// consumed as dynamic JSON; no strict runtime schema
// expected shape per usage:
type CoinGeckoSimplePriceResponse = Record<string, Record<string, number>>
```

### Search (`GET /search`) (used by sync scripts)

```ts
type CoinGeckoSearchCoin = {
  id: string
  name: string
  symbol: string
  market_cap_rank?: number | null
  thumb?: string
  large?: string
}

type CoinGeckoSearchResponse = {
  coins: Array<CoinGeckoSearchCoin>
}
```

### Asset platforms (`GET /asset_platforms`) (used by chain-icon sync script)

```ts
type CoinGeckoAssetPlatform = {
  id: string
  name: string
  image?: {
    thumb?: string
    small?: string
    large?: string
  }
}
```

## BigQuery Quotes Schema

Primary runtime query (`listOneClickQuotesByRecipient`) selects:

```ts
type BigQueryQuotesRow = {
  id: string
  originAsset: string | null
  destinationAsset: string | null
  recipient: string | null
  referral: string | null
  depositAddress: string | null
  accountId: string | null
  timestamp: Date | null
  actualAmountInUsd: number | null
  actualAmountOutUsd: number | null
}
```

Script query (`scripts/indexer/query-bq-quotes.ts`) additionally selects:

```ts
type BigQueryQuotesExtra = {
  actualAmountInFormatted?: string
  actualAmountOutFormatted?: string
  intentHashes?: Array<string>
  nearTxHashes?: Array<string>
}
```

## NEAR / FastNear JSON-RPC Schemas

### Generic JSON-RPC envelope

```ts
type JsonRpcRequest = {
  jsonrpc: '2.0'
  id: string
  method: string
  params?: unknown
}

type JsonRpcSuccess = {
  jsonrpc: '2.0'
  id: string
  result: unknown
}

type JsonRpcError = {
  jsonrpc: '2.0'
  id: string
  error: { code: number; message: string; data?: unknown }
}
```

### Method-level payloads used by app

```ts
// query(view_account)
type NearViewAccountResult = {
  amount?: string
}

// query(call_function: ft_balance_of / mt_balance_of / mt_tokens_for_owner)
type NearCallFunctionResult = {
  result?: Array<number> // bytes; decoded as UTF-8 JSON
}

// decoded `mt_tokens_for_owner` shape expected by parser
type MtTokensForOwnerDecoded = Array<string | { token_id?: string }>

// query(view_access_key)
type NearViewAccessKeyResult = {
  permission?: 'FullAccess' | { FunctionCall: unknown }
  error?: string
}

// tx(hash, signerId) result fields consumed
type NearTxResultUsed = {
  transaction_outcome?: {
    block_hash?: string
  }
}

// block(block_id) result fields consumed
type NearBlockResultUsed = {
  header?: {
    height?: number | string
    timestamp?: number | string
    timestamp_nanosec?: number | string
  }
}
```

## Stooq CSV Schema

`GET https://stooq.com/q/d/l/?s=<symbol>&i=d`

Required CSV headers parsed:

- `Date` (YYYY-MM-DD)
- `Close` (number)

```ts
type StooqDailyBar = {
  t: Date
  close: number
}
```

## Solver Relay Publish Schema

```ts
type PublishIntentsRequest = {
  quote_hashes: Array<string>
  signed_datas: Array<unknown>
}

type PublishIntentsSuccess = Array<string> // intent hashes

type PublishIntentsError = {
  code?: string
  message?: string
}
```

## External Payloads Persisted to Postgres

The following DB fields store external/raw provider structures directly:

- `bucket_order_legs.swap_details` (latest 1Click status `swapDetails` snapshot)
- `v2_order_leg_status_events.swap_details` (append-only status history)
- `v2_order_leg_quotes.request_json` (raw quote request sent to 1Click)
- `v2_order_leg_quotes.response_json` (raw quote response from 1Click)

External data also powers canonicalized snapshots:

- `v2_tokens` from 1Click token list
- `v2_token_price_points` from CoinGecko + 1Click prices
- `benchmark_price_points` from CoinGecko benchmark series

## Source Pointers

- `src/server/integrations/oneclick.ts`
- `src/server/integrations/coingecko.ts`
- `src/server/integrations/bigquery.ts`
- `src/server/integrations/jsonRpc.ts`
- `src/server/integrations/nearRpc.ts`
- `src/server/integrations/fastnear.ts`
- `src/server/integrations/stooq.ts`
- `src/server/services/marketDataProviders.ts`
- `src/server/services/bucketComponentMarketStats.ts`
- `src/server/services/intentsPrices.ts`
- `src/server/services/wallet.ts`
- `src/server/services/orderLifecycle.shared.ts`
- `src/server/services/orderLifecycle.status.ts`
- `src/server/services/orderLedger.ts`
- `src/server/services/orderLifecycleMetadata.ts`
- `src/server/trpc/routes/intents.ts`
- `scripts/indexer/query-bq-quotes.ts`
- `scripts/icons/sync-oneclick-token-icons.ts`
- `scripts/icons/sync-oneclick-chain-icons.ts`
- `scripts/market/sync-oneclick-coingecko-ids.ts`
