// @vitest-environment node
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'

import {
  createEphemeralDatabase,
  dropDatabase,
} from '../../../scripts/db/testDb'
import { runMigrations } from '../../../scripts/db/runMigrations'

const { Client } = pg

describe('login challenges store (postgres)', () => {
  let db: Awaited<ReturnType<typeof createEphemeralDatabase>>

  beforeAll(async () => {
    db = await createEphemeralDatabase({ prefix: 'bucket_vitest_login' })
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

  it('creates and consumes a login challenge atomically', async () => {
    const { createLoginChallenge, consumeLoginChallenge } =
      await import('@/server/store/loginChallenges')

    const nonce = randomBytes(32)
    const record = await createLoginChallenge({
      id: '00000000-0000-0000-0000-000000000001',
      nonce,
      userChainType: 'near',
      userAddress: 'user.near',
      payload: 'test payload',
      recipient: 'example.com',
    })

    expect(record.id).toBe('00000000-0000-0000-0000-000000000001')
    expect(record.expiresAtMs).toBeGreaterThan(record.createdAtMs)

    const consumed = await consumeLoginChallenge(record.id)
    expect(consumed?.id).toBe(record.id)
    expect(consumed?.userChainType).toBe('near')
    expect(consumed?.userAddress).toBe('user.near')

    const again = await consumeLoginChallenge(record.id)
    expect(again).toBeNull()
  })

  it('does not consume expired challenges', async () => {
    const { createLoginChallenge, consumeLoginChallenge } =
      await import('@/server/store/loginChallenges')

    const nonce = randomBytes(32)
    const record = await createLoginChallenge({
      id: '00000000-0000-0000-0000-000000000002',
      nonce,
      userChainType: 'near',
      userAddress: 'user.near',
      payload: 'expired payload',
      recipient: 'example.com',
    })

    const client = new Client({ connectionString: db.databaseUrl })
    await client.connect()
    try {
      await client.query(
        "update login_challenges set expires_at = now() - interval '1 minute' where id = $1",
        [record.id],
      )
    } finally {
      await client.end()
    }

    const consumed = await consumeLoginChallenge(record.id)
    expect(consumed).toBeNull()
  })
})
