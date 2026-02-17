import { randomUUID } from 'node:crypto'

import { sql } from 'kysely'

import type { OneClickQuoteResponse } from '@/server/integrations/oneclick'
import type { Order } from '@/shared/domain/types'

import { getAppDb } from '@/server/db/appDb'
import {
  ensureV2TokenRegistryFresh,
  getV2TokenRegistryByIds,
} from '@/server/services/tokenRegistry'

function parseIntegerBigInt(value: string | undefined): bigint | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return null

  try {
    return BigInt(trimmed)
  } catch {
    return null
  }
}

function parseDecimalString(value: string | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) return null
  return trimmed
}

function parseBaseIntegerString(value: string | undefined): string | null {
  const parsed = parseIntegerBigInt(value)
  return parsed === null ? null : parsed.toString()
}

function firstNonEmpty(
  values: Array<string | undefined | null>,
): string | null {
  for (const value of values) {
    const trimmed = value?.trim()
    if (trimmed) return trimmed
  }
  return null
}

function firstIntentHash(leg: Order['swapLegs'][number]): string | null {
  return (
    leg.swapDetails?.intentHashes?.map((value) => value.trim()).find(Boolean) ??
    null
  )
}

function firstTxHash(leg: Order['swapLegs'][number]): string | null {
  return firstNonEmpty([
    ...(leg.swapDetails?.nearTxHashes ?? []),
    ...(leg.swapDetails?.originChainTxHashes?.map((tx) => tx.hash) ?? []),
    ...(leg.swapDetails?.destinationChainTxHashes?.map((tx) => tx.hash) ?? []),
  ])
}

function inferChainTypeFromTokenId(tokenId: string): 'near' | 'evm' | 'solana' {
  const normalized = tokenId.trim().toLowerCase()

  if (
    normalized.startsWith('spl:') ||
    normalized.startsWith('sol:') ||
    normalized.startsWith('1cs_v1:sol:')
  ) {
    return 'solana'
  }

  if (
    normalized.startsWith('nep141:') ||
    normalized.startsWith('near:') ||
    normalized.startsWith('1cs_v1:near:') ||
    normalized.endsWith('.near')
  ) {
    return 'near'
  }

  return 'evm'
}

function detailsChanged(
  a: Order['swapLegs'][number]['swapDetails'],
  b: Order['swapLegs'][number]['swapDetails'],
): boolean {
  return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
}

async function getOrderLegIdByIndex(
  orderId: string,
): Promise<Map<number, string>> {
  const db = getAppDb()
  const rows = await db
    .selectFrom('basket_order_legs')
    .select(['id', 'leg_index'])
    .where('order_id', '=', orderId)
    .execute()

  return new Map(rows.map((row) => [row.leg_index, row.id]))
}

async function ensureLedgerTokensExist(tokenIds: Array<string>): Promise<void> {
  const unique = Array.from(
    new Set(tokenIds.map((tokenId) => tokenId.trim()).filter(Boolean)),
  )
  if (unique.length === 0) return

  try {
    await ensureV2TokenRegistryFresh()
  } catch {
    // Continue with placeholder upserts.
  }

  const existingById = await getV2TokenRegistryByIds(unique)
  const missing = unique.filter((tokenId) => !existingById.has(tokenId))
  if (missing.length === 0) return

  const nowIso = new Date().toISOString()
  const db = getAppDb()

  await db
    .insertInto('v2_tokens')
    .values(
      missing.map((tokenId) => ({
        token_id: tokenId,
        chain_type: inferChainTypeFromTokenId(tokenId),
        contract_address: null,
        decimals: 0,
        symbol: tokenId,
        name: tokenId,
        icon_url: null,
        coingecko_id: null,
        source: 'manual' as const,
        updated_at: nowIso,
      })),
    )
    .onConflict((oc) => oc.column('token_id').doNothing())
    .execute()
}

export async function appendOrderLegQuotes(args: {
  orderId: string
  quoteRequests: Array<Record<string, unknown>>
  quoteResponses: Array<OneClickQuoteResponse>
  isDryRun: boolean
  quotedAt?: Date
}): Promise<number> {
  if (args.quoteResponses.length === 0) return 0

  const legIdByIndex = await getOrderLegIdByIndex(args.orderId)
  const quotedAt = (args.quotedAt ?? new Date()).toISOString()

  const values = args.quoteResponses
    .map((response, idx) => {
      const legId = legIdByIndex.get(idx)
      if (!legId) return null

      return {
        id: randomUUID(),
        basket_order_leg_id: legId,
        quoted_at: quotedAt,
        is_dry_run: args.isDryRun,
        amount_in_usd: parseDecimalString(response.quote.amountInUsd),
        amount_out_est_base: parseBaseIntegerString(response.quote.amountOut),
        amount_out_min_base: parseBaseIntegerString(
          response.quote.minAmountOut,
        ),
        request_json: args.quoteRequests[idx] ?? {},
        response_json: response,
      }
    })
    .filter(
      (
        row,
      ): row is {
        id: string
        basket_order_leg_id: string
        quoted_at: string
        is_dry_run: boolean
        amount_in_usd: string | null
        amount_out_est_base: string | null
        amount_out_min_base: string | null
        request_json: Record<string, unknown>
        response_json: OneClickQuoteResponse
      } => Boolean(row),
    )

  if (values.length === 0) return 0

  const db = getAppDb()
  await db.insertInto('v2_order_leg_quotes').values(values).execute()
  return values.length
}

export async function appendOrderLegStatusEvents(args: {
  orderId: string
  previousOrder: Order
  nextOrder: Order
  observedAt?: Date
}): Promise<number> {
  const legIdByIndex = await getOrderLegIdByIndex(args.orderId)

  const rows = args.nextOrder.swapLegs
    .map((nextLeg, idx) => {
      const legId = legIdByIndex.get(idx)
      if (!legId) return null

      const prevLeg = args.previousOrder.swapLegs[idx]
      const didChange =
        prevLeg.status !== nextLeg.status ||
        detailsChanged(prevLeg.swapDetails, nextLeg.swapDetails)

      if (!didChange) return null

      const txHash = firstTxHash(nextLeg) ?? firstTxHash(prevLeg) ?? null

      const observedAt =
        nextLeg.updatedAt?.toISOString() ??
        args.observedAt?.toISOString() ??
        args.nextOrder.updatedAt.toISOString()

      return {
        id: randomUUID(),
        basket_order_leg_id: legId,
        observed_at: observedAt,
        status: nextLeg.status,
        amount_in_base: parseBaseIntegerString(
          nextLeg.swapDetails?.amountIn ?? nextLeg.amountIn,
        ),
        amount_out_base: parseBaseIntegerString(nextLeg.swapDetails?.amountOut),
        intent_hash: firstIntentHash(nextLeg),
        tx_hash: txHash,
        swap_details: nextLeg.swapDetails ?? null,
      }
    })
    .filter(
      (
        row,
      ): row is {
        id: string
        basket_order_leg_id: string
        observed_at: string
        status: string
        amount_in_base: string | null
        amount_out_base: string | null
        intent_hash: string | null
        tx_hash: string | null
        swap_details: unknown | null
      } => Boolean(row),
    )

  if (rows.length === 0) return 0

  const db = getAppDb()
  await db.insertInto('v2_order_leg_status_events').values(rows).execute()
  return rows.length
}

export async function syncOrderLedgerFromOrder(args: {
  order: Order
}): Promise<number> {
  const order = args.order
  if (order.status !== 'SUCCESS') return 0

  const tokenIds = new Set<string>()
  for (const leg of order.swapLegs) {
    if (leg.status !== 'SUCCESS') continue

    const fundingTokenId = (
      leg.fundingTokenId ?? order.quote.fundingTokenId
    ).trim()
    const destinationTokenId = leg.destinationAssetId.trim()

    if (fundingTokenId) tokenIds.add(fundingTokenId)
    if (destinationTokenId) tokenIds.add(destinationTokenId)
  }

  await ensureLedgerTokensExist(Array.from(tokenIds))

  const db = getAppDb()
  const orderBlockHeight = order.openBlockHeight ?? null
  const orderBlockTimestamp = order.openBlockTimestamp?.toISOString() ?? null

  let syncedTransactions = 0

  for (const [legIndex, leg] of order.swapLegs.entries()) {
    if (leg.status !== 'SUCCESS') continue

    const fundingTokenId = (
      leg.fundingTokenId ?? order.quote.fundingTokenId
    ).trim()
    const destinationTokenId = leg.destinationAssetId.trim()
    if (!fundingTokenId || !destinationTokenId) continue

    const amountInBase = parseIntegerBigInt(
      leg.swapDetails?.amountIn ?? leg.amountIn,
    )
    const amountOutBase = parseIntegerBigInt(
      leg.swapDetails?.amountOut ??
        order.quote.legs[legIndex]?.estimatedOutAmount,
    )

    const deltaByToken = new Map<string, bigint>()

    if (amountInBase !== null && amountInBase !== 0n) {
      const debit = amountInBase < 0n ? amountInBase : -amountInBase
      deltaByToken.set(
        fundingTokenId,
        (deltaByToken.get(fundingTokenId) ?? 0n) + debit,
      )
    }

    if (amountOutBase !== null && amountOutBase !== 0n) {
      const credit = amountOutBase < 0n ? -amountOutBase : amountOutBase
      deltaByToken.set(
        destinationTokenId,
        (deltaByToken.get(destinationTokenId) ?? 0n) + credit,
      )
    }

    if (deltaByToken.size === 0) continue

    const occurredAt = leg.updatedAt ?? order.openSettledAt ?? order.updatedAt

    const sourceRef = `order:${order.id}:leg:${legIndex}`
    const txIntentHash = firstIntentHash(leg)
    const txHash = firstTxHash(leg)

    const tx = await db
      .insertInto('v2_ledger_transactions')
      .values({
        id: randomUUID(),
        user_id: order.intentsAccountId,
        occurred_at: occurredAt.toISOString(),
        source: 'order',
        source_ref: sourceRef,
        order_id: order.id,
        intent_hash: txIntentHash,
        tx_hash: txHash,
        block_height: orderBlockHeight,
        block_timestamp: orderBlockTimestamp,
        is_provisional: false,
        metadata: {
          order_kind: order.quote.kind,
          leg_index: legIndex,
          funding_token_id: fundingTokenId,
          destination_token_id: destinationTokenId,
        },
      })
      .onConflict((oc) =>
        oc.columns(['user_id', 'source', 'source_ref']).doUpdateSet({
          occurred_at: occurredAt.toISOString(),
          order_id: order.id,
          intent_hash: txIntentHash,
          tx_hash: txHash,
          block_height: orderBlockHeight,
          block_timestamp: orderBlockTimestamp,
          is_provisional: false,
          metadata: {
            order_kind: order.quote.kind,
            leg_index: legIndex,
            funding_token_id: fundingTokenId,
            destination_token_id: destinationTokenId,
          },
        }),
      )
      .returning('id')
      .executeTakeFirst()

    const ledgerTransactionId = tx?.id
    if (!ledgerTransactionId) continue

    const entryValues = Array.from(deltaByToken.entries()).map(
      ([tokenId, delta]) => ({
        id: randomUUID(),
        ledger_transaction_id: ledgerTransactionId,
        token_id: tokenId,
        delta_base: delta.toString(),
        delta_usd: null,
        created_at: occurredAt.toISOString(),
      }),
    )

    await db
      .insertInto('v2_ledger_entries')
      .values(entryValues)
      .onConflict((oc) =>
        oc.columns(['ledger_transaction_id', 'token_id']).doUpdateSet({
          delta_base: sql`excluded.delta_base`,
          delta_usd: sql`excluded.delta_usd`,
        }),
      )
      .execute()

    syncedTransactions += 1
  }

  return syncedTransactions
}
