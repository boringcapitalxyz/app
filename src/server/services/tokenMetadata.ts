import { z } from 'zod'

import {
  getPikespeakDbPool,
  isPikespeakDbConfigured,
} from '@/server/db/pikespeak'
import { getOrSetCache } from '@/server/lib/cache'

const IntentTokenRowSchema = z.object({
  token_id: z.string().min(1),
  symbol: z.string().min(1).nullable().optional(),
  icon_url: z.string().min(1).nullable().optional(),
})

export type IntentTokenMetadata = {
  symbol?: string
  icon?: string
}

export async function getIntentTokenMetadata(
  tokenIds: Array<string>,
): Promise<Map<string, IntentTokenMetadata>> {
  const uniqueIds = Array.from(new Set(tokenIds.filter(Boolean)))
  if (uniqueIds.length === 0) return new Map()
  if (!isPikespeakDbConfigured()) return new Map()

  uniqueIds.sort()

  const rows = await getOrSetCache({
    key: `pikespeak:intents:token-meta:${uniqueIds.join('|')}`,
    ttlMs: 10 * 60 * 1000,
    factory: async () => {
      const pool = getPikespeakDbPool()
      const res = await pool.query<z.infer<typeof IntentTokenRowSchema>>(
        `
          SELECT token_id, symbol, icon_url
          FROM silver.intent_token_metadata
          WHERE token_id = ANY($1::text[])
        `,
        [uniqueIds],
      )
      return z.array(IntentTokenRowSchema).parse(res.rows)
    },
  })

  const out = new Map<string, IntentTokenMetadata>()
  for (const row of rows) {
    out.set(row.token_id, {
      symbol: row.symbol ?? undefined,
      icon: row.icon_url ?? undefined,
    })
  }
  return out
}
