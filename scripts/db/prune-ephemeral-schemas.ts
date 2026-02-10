import { pruneEphemeralSchemas } from './testDb'

const result = await pruneEphemeralSchemas()

if (result.failed.length > 0) {
  console.error(
    `Failed to drop ${result.failed.length} ephemeral schema(s):`,
    result.failed,
  )
  process.exit(1)
}

if (result.dropped.length === 0) {
  console.log('No ephemeral schemas found.')
} else {
  console.log(`Dropped ${result.dropped.length} ephemeral schema(s).`)
}
