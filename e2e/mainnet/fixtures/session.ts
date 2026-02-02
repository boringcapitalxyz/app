import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function getRepoRoot(): string {
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
  )
}

export function getSessionId(): string {
  const existing = (process.env.E2E_SESSION_ID ?? '').trim()
  if (existing) return existing

  const now = new Date()
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')

  const next = `e2e-${stamp}`
  process.env.E2E_SESSION_ID = next
  return next
}

export function getSessionDir(): string {
  return path.join(getRepoRoot(), 'tmp', getSessionId())
}

export function ensureSessionDir(): string {
  const dir = getSessionDir()
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function sessionPath(...parts: Array<string>): string {
  return path.join(ensureSessionDir(), ...parts)
}
