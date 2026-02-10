import { randomUUID } from 'node:crypto'

import type { AppSession, AuthChainType } from '@/server/utils/session'
import { getAppDb } from '@/server/db/appDb'

function toIso(d: Date): string {
  return d.toISOString()
}

export async function upsertUser(args: {
  id: string
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = toIso(args.now ?? new Date())

  await db
    .insertInto('users')
    .values({ id: args.id, last_seen_at: nowIso })
    .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: nowIso }))
    .execute()
}

export async function upsertUserIdentity(args: {
  userId: string
  chainType: AuthChainType
  address: string
  now?: Date
}): Promise<void> {
  const db = getAppDb()
  const nowIso = toIso(args.now ?? new Date())

  await db
    .insertInto('user_identities')
    .values({
      id: randomUUID(),
      user_id: args.userId,
      chain_type: args.chainType,
      address: args.address,
      last_used_at: nowIso,
    })
    .onConflict((oc) =>
      oc.columns(['chain_type', 'address']).doUpdateSet({
        user_id: args.userId,
        last_used_at: nowIso,
      }),
    )
    .execute()
}

export async function upsertUserFromSession(
  session: AppSession,
): Promise<void> {
  const db = getAppDb()
  const nowIso = toIso(new Date())

  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('users')
      .values({ id: session.intentsUserId, last_seen_at: nowIso })
      .onConflict((oc) => oc.column('id').doUpdateSet({ last_seen_at: nowIso }))
      .execute()

    await trx
      .insertInto('user_identities')
      .values({
        id: randomUUID(),
        user_id: session.intentsUserId,
        chain_type: session.chainType,
        address: session.address,
        last_used_at: nowIso,
      })
      .onConflict((oc) =>
        oc.columns(['chain_type', 'address']).doUpdateSet({
          user_id: session.intentsUserId,
          last_used_at: nowIso,
        }),
      )
      .execute()
  })
}
