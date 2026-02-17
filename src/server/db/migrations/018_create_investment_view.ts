import { sql } from 'kysely'
import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      CREATE OR REPLACE VIEW investment_view AS
      WITH latest_success_exit AS (
        SELECT DISTINCT ON (o.exit_for_order_id)
          o.exit_for_order_id AS investment_order_id,
          o.id AS close_order_id,
          o.created_at AS close_order_created_at,
          o.open_settled_at AS close_order_settled_at,
          o.open_intent_hash AS close_order_intent_hash,
          o.open_tx_hash AS close_order_tx_hash,
          o.open_block_height AS close_order_block_height,
          o.open_block_timestamp AS close_order_block_timestamp
        FROM basket_orders o
        WHERE o.kind = 'EXIT'
          AND o.status = 'SUCCESS'
          AND o.exit_for_order_id IS NOT NULL
        ORDER BY o.exit_for_order_id, o.created_at DESC, o.updated_at DESC
      )
      SELECT
        invest.id AS investment_order_id,
        invest.intents_account_id,
        invest.basket_id,
        invest.created_at AS investment_created_at,
        invest.status AS investment_status,
        invest.id AS open_order_id,
        latest_exit.close_order_id,
        COALESCE(invest.open_settled_at, invest.created_at) AS open_at,
        COALESCE(
          invest.close_settled_at,
          latest_exit.close_order_settled_at,
          latest_exit.close_order_created_at
        ) AS close_at,
        invest.open_intent_hash,
        COALESCE(invest.close_intent_hash, latest_exit.close_order_intent_hash)
          AS close_intent_hash,
        invest.open_tx_hash,
        COALESCE(invest.close_tx_hash, latest_exit.close_order_tx_hash)
          AS close_tx_hash,
        invest.open_block_height,
        COALESCE(
          invest.close_block_height,
          latest_exit.close_order_block_height
        ) AS close_block_height,
        invest.open_block_timestamp,
        COALESCE(
          invest.close_block_timestamp,
          latest_exit.close_order_block_timestamp
        ) AS close_block_timestamp
      FROM basket_orders invest
      LEFT JOIN latest_success_exit latest_exit
        ON latest_exit.investment_order_id = invest.id
      WHERE invest.kind = 'INVEST'
    `.compile(db),
  )
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.executeQuery(
    sql`
      DROP VIEW IF EXISTS investment_view
    `.compile(db),
  )
}
