/**
 * RPC utility functions for encoding/decoding data for NEAR RPC calls.
 */

/**
 * Encode arguments as base64 JSON string for NEAR RPC calls.
 */
export function encodeArgsBase64(args: unknown): string {
  return Buffer.from(JSON.stringify(args)).toString('base64')
}

/**
 * Decode a byte array (from RPC response) to JSON.
 */
export function decodeJsonFromBytes(bytes: Array<number>): unknown {
  const text = Buffer.from(bytes).toString('utf-8')
  return JSON.parse(text)
}
