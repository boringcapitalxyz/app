import type { Kysely } from 'kysely'

// Compatibility shim:
// Some environments already recorded this migration name in `kysely_migration`.
// Keep this file present so future migrations can run across mixed histories.
export async function up(_db: Kysely<unknown>): Promise<void> {
  // no-op
}

export async function down(_db: Kysely<unknown>): Promise<void> {
  // no-op
}
