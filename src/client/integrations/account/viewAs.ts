import { base58 } from '@scure/base'

import type { ChainType } from '@/client/integrations/wallet/context'
import { normalizeEvmAddress } from '@/client/integrations/wallet/shared/addressConversion'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

const LOCATION_CHANGE_EVENT = 'bucket:location-change'

let historyPatchRefCount = 0
let originalPushState: History['pushState'] | null = null
let originalReplaceState: History['replaceState'] | null = null

export type ViewAsIdentity = {
  chainType: ChainType
  address: string
  raw: string
}

export type ViewAsParseResult = {
  value: ViewAsIdentity | null
  error: string | null
}

function emitLocationChange() {
  window.dispatchEvent(new Event(LOCATION_CHANGE_EVENT))
}

function patchHistoryMethods() {
  if (typeof window === 'undefined') return
  if (historyPatchRefCount > 0) {
    historyPatchRefCount += 1
    return
  }

  originalPushState = window.history.pushState
  originalReplaceState = window.history.replaceState

  window.history.pushState = function pushStatePatched(
    ...args: Parameters<History['pushState']>
  ) {
    originalPushState?.apply(window.history, args)
    emitLocationChange()
  }

  window.history.replaceState = function replaceStatePatched(
    ...args: Parameters<History['replaceState']>
  ) {
    originalReplaceState?.apply(window.history, args)
    emitLocationChange()
  }

  historyPatchRefCount = 1
}

function unpatchHistoryMethods() {
  if (typeof window === 'undefined') return
  if (historyPatchRefCount <= 0) return

  historyPatchRefCount -= 1
  if (historyPatchRefCount > 0) return

  if (originalPushState) window.history.pushState = originalPushState
  if (originalReplaceState) window.history.replaceState = originalReplaceState
  originalPushState = null
  originalReplaceState = null
}

function normalizeNearAddress(address: string): string | null {
  const normalized = address.trim().toLowerCase()
  if (normalized.length < 2 || normalized.length > 64) return null
  if (!/^[a-z0-9._-]+$/.test(normalized)) return null
  if (/^[._-]|[._-]$/.test(normalized)) return null
  if (/[._-]{2,}/.test(normalized)) return null
  return normalized
}

function normalizeSolanaAddress(address: string): string | null {
  const normalized = address.trim()
  if (!normalized) return null

  try {
    const decoded = base58.decode(normalized)
    if (decoded.length !== 32) return null
    return normalized
  } catch {
    return null
  }
}

function normalizeTonAddress(address: string): string | null {
  const normalized = address.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(normalized)) return null
  return normalized
}

function normalizeStellarAddress(address: string): string | null {
  const normalized = address.trim().toUpperCase()
  if (!/^G[A-Z2-7]{55}$/.test(normalized)) return null
  return normalized
}

function normalizeTronAddress(address: string): string | null {
  const normalized = address.trim()
  if (!/^[1-9A-HJ-NP-Za-km-z]{34}$/.test(normalized)) return null
  return normalized
}

function normalizeWebAuthnAddress(address: string): string | null {
  const normalized = address.trim()
  if (!normalized) return null
  if (!normalized.includes(':')) return null
  return normalized
}

function normalizeAddressForChain(
  chainType: ChainType,
  address: string,
): string | null {
  switch (chainType) {
    case 'near':
      return normalizeNearAddress(address)
    case 'evm':
      return normalizeEvmAddress(address)
    case 'solana':
      return normalizeSolanaAddress(address)
    case 'ton':
      return normalizeTonAddress(address)
    case 'stellar':
      return normalizeStellarAddress(address)
    case 'tron':
      return normalizeTronAddress(address)
    case 'webauthn':
      return normalizeWebAuthnAddress(address)
    default:
      return null
  }
}

function parseChainType(rawChain: string): ChainType | null {
  const chain = rawChain.trim().toLowerCase()
  if (
    chain === 'near' ||
    chain === 'evm' ||
    chain === 'solana' ||
    chain === 'ton' ||
    chain === 'stellar' ||
    chain === 'tron' ||
    chain === 'webauthn'
  ) {
    return chain
  }
  return null
}

export function serializeViewAs(value: {
  chainType: ChainType
  address: string
}): string {
  return `${value.chainType}:${value.address}`
}

export function parseViewAsParam(rawValue: string): ViewAsParseResult {
  const raw = rawValue.trim()
  if (!raw) {
    return { value: null, error: 'Empty `viewAs` query parameter.' }
  }

  const delimiter = raw.indexOf(':')
  if (delimiter <= 0) {
    return {
      value: null,
      error: 'Invalid `viewAs` format. Expected `viewAs={chain}:{address}`.',
    }
  }

  const chainType = parseChainType(raw.slice(0, delimiter))
  if (!chainType) {
    return {
      value: null,
      error:
        'Unsupported `viewAs` chain. Use near, evm, solana, ton, stellar, tron, or webauthn.',
    }
  }

  const rawAddress = raw.slice(delimiter + 1)
  const normalizedAddress = normalizeAddressForChain(chainType, rawAddress)
  if (!normalizedAddress) {
    return {
      value: null,
      error: `Invalid ${chainType.toUpperCase()} address in \`viewAs\`.`,
    }
  }

  if (
    !deriveIntentsUserId({
      chainType,
      address: normalizedAddress,
    })
  ) {
    return {
      value: null,
      error: `Unable to derive identity for \`${chainType}:${normalizedAddress}\`.`,
    }
  }

  const value: ViewAsIdentity = {
    chainType,
    address: normalizedAddress,
    raw: serializeViewAs({
      chainType,
      address: normalizedAddress,
    }),
  }
  return { value, error: null }
}

export function getCurrentLocationSearch(): string {
  if (typeof window === 'undefined') return ''
  return window.location.search
}

export function readViewAsFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get('viewAs')?.trim()
  return raw ? raw : null
}

export function replaceCurrentViewAsInUrl(rawViewAs: string | null) {
  if (typeof window === 'undefined') return

  const current = new URL(window.location.href)
  if (rawViewAs?.trim()) {
    current.searchParams.set('viewAs', rawViewAs.trim())
  } else {
    current.searchParams.delete('viewAs')
  }

  const nextHref = `${current.pathname}${current.search}${current.hash}`
  const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (nextHref === currentHref) return

  window.history.replaceState(window.history.state, '', nextHref)
}

export function subscribeToLocationSearchChanges(callback: () => void) {
  if (typeof window === 'undefined') return () => {}

  patchHistoryMethods()

  const onChange = () => {
    callback()
  }

  window.addEventListener('popstate', onChange)
  window.addEventListener(LOCATION_CHANGE_EVENT, onChange)

  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(LOCATION_CHANGE_EVENT, onChange)
    unpatchHistoryMethods()
  }
}
