// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

import type { AppSession } from '@/server/utils/session'

const { Client } = pg

describe('users store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_users' })
    process.env.APP_DATABASE_URL = db.databaseUrl

    const { resetServerEnvForTests } = await import('@/server/env')
    resetServerEnvForTests()

    await runMigrations({
      databaseUrl: db.databaseUrl,
      migrationTableSchema: db.kind === 'schema' ? db.dbName : undefined,
    })
  })

  afterAll(async () => {
    const { destroyAppDbForTests } = await import('@/server/db/appDb')
    await destroyAppDbForTests()
    await dropDatabase(db)
  })

  it('upserts a user and identity from session', async () => {
    const { upsertUserFromSession } = await import('@/server/store/users')

    const session: AppSession = {
      intentsUserId: '0'.repeat(64),
      chainType: 'near',
      address: 'user.near',
    }

    await upsertUserFromSession(session)
    await upsertUserFromSession(session)

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()

    try {
      const users = await client.query<{ id: string; last_seen_at: string }>(
        'select id, last_seen_at from users where id = $1',
        [session.intentsUserId],
      )
      expect(users.rowCount).toBe(1)
      expect(users.rows[0]?.last_seen_at).toBeTruthy()

      const identities = await client.query<{
        user_id: string
        chain_type: string
        address: string
        last_used_at: string
      }>(
        'select user_id, chain_type, address, last_used_at from user_identities where chain_type = $1 and address = $2',
        [session.chainType, session.address],
      )
      expect(identities.rowCount).toBe(1)
      expect(identities.rows[0]?.user_id).toBe(session.intentsUserId)
      expect(identities.rows[0]?.last_used_at).toBeTruthy()
    } finally {
      await client.end()
    }
  })
})
