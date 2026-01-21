1. Crypto Basket Builder lets a user:

pick a preconfigured basket (e.g., BTC 70% / ETH 30%)

press Swap (one confirmation UX, even if multiple swaps are executed)

track PnL and compare vs BTC and S&P 500 (benchmark series)

Execution uses 1Click’s flow:

POST /v0/quote (dry preview) → confirm quote (non-dry) to obtain deposit details

user deposits → track via GET /v0/status (optionally auto-submit tx hash to POST /v0/deposit/submit to speed up processing) (https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api)

We will store and index everything ourselves in Postgres and compute holdings/PnL from:

on-chain Verifier events emitted as EVENT_JSON (TokenDiff, MtTransfer, etc.) (https://docs.near-intents.org/near-intents/market-makers/verifier/events)

1Click quote params + status polling for UX responsiveness (https://docs.near-intents.org/near-intents/integration/distribution-channels/1click-api)

2. Goals and non-goals
   2.1 Goals (MVP)

Basket selection + one-time buy (no recurring / DCA in MVP)

Preconfigured baskets only (curated catalog)

Execution via 1Click (with app fees)

Portfolio dashboard:

holdings by asset

average cost basis

simple PnL

benchmark comparison vs BTC and S&P 500

Exportable history (CSV)

2.2 Non-goals (MVP)

Automatic rebalancing schedules

Tax reports

Per-lot accounting (FIFO/LIFO)

Fully permissionless user-created baskets marketplace (planned later)

3. Style

Target Retro UI, keep it super simple HTML

4. Key product decisions
   4.1 Basket design

Weights: fixed (sum = 100%)

Rebalancing: user-triggered

Trades supported: buy + sell

Benchmarks: custom per basket (but BTC is always available)

4.2 Execution model (important)

We do not mint a basket share token (“no” to basket share token).

Instead, a basket purchase is represented as:

one “Basket Order”

executed via N swaps (legs), hidden behind one CTA and one progress indicator

4.3 Where assets end up

Assets land in the user’s Intents account (recipientType = INTENTS), consistent with your earlier architecture direction.

4.4 Token identity (your “detectable via mft/representation” point)

Within NEAR Intents, tokens are identified via string token IDs with a prefix for the standard, e.g.:

nep141:<contract> (fungible tokens)

nep245:<contract>:<token_id> (multi-token)
…as documented under Verifier token identification.

In 1Click quotes, assets often look like:

nep141:arb-0x…omft.near

nep141:sol-…omft.near
This structure lets us detect origin chain / representation patterns for canonicalization.

5. User experience requirements
   5.1 Core flow: Buy a basket
   Step A — Select basket

Show basket name, description, constituents, weights, “risk tag”, and benchmark

Show supported funding assets (default from /v0/tokens list)

Step B — Enter amount & preview

User chooses:

funding asset

spend amount

slippage tolerance (bps)

App calls POST /v0/quote with dry:true (preview)

UI shows:

expected allocations per leg

estimated total fees (protocol + app fee + estimated execution spreads)

disclaimer that USD amount in quote is display-only (do not compute with it)

Step C — Confirm & execute

App calls POST /v0/quote with dry:false to receive deposit data (and for memo chains, memo info)

User signs/sends deposit from their wallet

App can optionally call POST /v0/deposit/submit with the deposit tx hash to speed up processing (ideally auto-submitted; manual entry only as troubleshooting)

Step D — Track status

Single progress bar states map to 1Click statuses:

PENDING_DEPOSIT → PROCESSING → SUCCESS

or INCOMPLETE_DEPOSIT / REFUNDED / FAILED

Step E — Portfolio updates

Once SUCCESS, show:

actual amounts received

average cost updates

new PnL line

5.2 Refund / failure UX

Minimal copy (your preference), but must include:

what happened (REFUNDED/FAILED)

“Retry” CTA

link to details (tx hashes, deposit address, status snapshots)

6. Functional requirements
   6.1 Basket catalog

Admin can define baskets:

name, description, tags

benchmark config

components: asset_id (NEAR Intents token id), weight_bps

Version baskets (immutable snapshots) for reproducibility

6.2 Quote & execution service
Must support all key 1Click parameters

swapType (EXACT_INPUT / EXACT_OUTPUT / FLEX_INPUT / ANY_INPUT)

depositType (ORIGIN_CHAIN / INTENTS)

recipientType (DESTINATION_CHAIN / INTENTS)

depositMode (SIMPLE / MEMO)

refundTo + refundType

Recommended swapType for baskets

Default to EXACT_INPUT so allocation maps cleanly to “spend X per leg”, and refunds are deterministic.

6.3 App fees

Configure appFees in quote requests

Fees are charged in input token and calculated per documented rules (EXACT_IN / EXACT_OUT).

6.4 Portfolio accounting & PnL

Holdings source of truth:

computed from your indexer (Verifier events) + internal ledger tables

Cost basis:

average cost

PnL:

simple: value_now − cost_basis_value

Important constraint: 1Click docs warn amountOutUsd is display-only and must not be used for business logic.

6.5 Benchmarks

BTC benchmark:

can be pulled from CoinGecko by coin id (bitcoin) using /simple/price or historic endpoints

S&P 500 benchmark:

PRD assumes a licensed index feed OR an approved proxy (e.g., SPY) depending on your compliance approach

store it in benchmark_price_points
