---
name: bucket-market-data
description: 'Maintain market data pipelines for the Bucket app: token registry, price time series, benchmark series (BTC/S&P 500/etc.), provider fallback, caching, and rate-limit handling. Use when changing pricing/benchmark logic or adding new providers.'
license: MIT
metadata:
  author: bucket
  version: '1.0.0'
---

# Bucket Market Data + Benchmarks

## Scope

Use this skill when working on:

- Token registry refresh (1Click `/v0/tokens` → `v2_tokens`)
- Token USD price points (`v2_token_price_points`)
- Benchmark series storage (`benchmark_price_points`)
- Provider fallback (CoinGecko / 1Click / DBData / App DB)
- Rate-limit handling + caching

## Key code paths

- Market data service entrypoint: `src/server/services/marketData.ts`
- Implementation: `src/server/services/market-data/service.ts`
- Providers:
  - CoinGecko: `src/server/services/market-data/providers/coinGeckoAdapter.ts` + `src/server/integrations/coingecko.ts`
  - Stooq daily: `src/server/integrations/stooq.ts`
  - 1Click token price: `src/server/services/market-data/providers/oneClickAdapter.ts`
  - App DB token series: `src/server/services/market-data/providers/appDbAdapter.ts`
  - Optional DBData provider: `src/server/services/market-data/providers/dbDataAdapter.ts`
- Token registry: `src/server/services/tokenRegistry.ts`
- Price snapshot: `src/server/services/priceSnapshot.ts`
- Benchmark persistence: `src/server/services/benchmarkPricePoints.ts`

## Data tables

- `v2_tokens` (token metadata)
- `v2_token_price_points` (USD series by token)
- `benchmark_price_points` (BTC/S&P 500/etc.)

See `docs/db-schema-v2.md` for details.

## Live pricing switch

Live prices can be disabled by env (`LIVE_PRICES_DISABLED`). When disabled, market data should fall back to mock series where appropriate.

## Provider rules

- Treat all external responses as untrusted → validate/normalize.
- Rate limits happen → use cooldown/caching.
- Prefer storing fetched series in Postgres so the app can serve historical charts reliably.

## Benchmarks

- BTC benchmark uses CoinGecko (benchmark id: `bitcoin`).
- S&P 500 benchmark uses a daily series source (currently `stooqDaily` in `integrations/stooq.ts`).
- Benchmarks are persisted in `benchmark_price_points` best-effort.

## Scripts that support market data

- CoinGecko id mapping: `scripts/market/sync-oneclick-coingecko-ids.ts`
- Token icons: `scripts/icons/sync-oneclick-token-icons.ts`
- Chain icons: `scripts/icons/sync-oneclick-chain-icons.ts`

## Discovery questions (multiple choice)

**1) What are we adding/changing?**

- A) New benchmark (e.g. NASDAQ)
- B) New token price provider
- C) Caching/TTL tweaks
- D) Rate-limit behavior
- E) Schema/storage changes

**2) Required resolution?**

- A) Daily only
- B) Hourly + daily
- C) Realtime spot only (no series)

**3) Data retention policy?**

- A) Keep everything
- B) Keep last 30/90/365 days
- C) Compact/aggregate old data

**4) Correctness requirements?**

- A) Best-effort display (ok to be stale)
- B) Must be fresh (<5 min)
- C) Must be exact for accounting (usually NOT feasible; accounting uses ledger)

## Implementation checklist

- [ ] External provider parsing/validation is robust
- [ ] New series writes are idempotent (UPSERT on primary keys)
- [ ] Indices support query patterns (token, interval, t desc)
- [ ] Rate limiting has safe fallback path
- [ ] Live prices can be turned off without crashes
- [ ] Tests for provider adapters and error mapping

## Guardrails

- Pricing/benchmarks are for display/valuation only; never use them to “prove” execution correctness.
- Do not increase provider call volume without adding caching/cooldowns.

## Output contract

Deliver:

- Provider/service changes + any schema updates
- Tests for the new behavior
- Notes on caching/rate-limit impact
