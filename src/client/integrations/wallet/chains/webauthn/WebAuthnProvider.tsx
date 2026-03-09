import { useCallback, useEffect, useMemo, useState } from 'react'

import { base58 } from '@scure/base'

import type { PropsWithChildren } from 'react'
import type { WalletState } from '../../context'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import type { WalletReason } from '@/shared/errors'
import { createContextOrThrow } from '@/client/integrations/wallet/shared/createContextOrThrow'
import {
  createWalletAppError,
  normalizeWalletError,
  toWalletError,
} from '@/client/integrations/wallet/appError'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { formatLocalMonthDayTime } from '@/shared/format'
import { getRelyingPartyIdFromHostname } from '@/shared/webauthn'

export type WebAuthnCredential = {
  publicKey: string
  rawId: string
  hostname?: string
}

export type WebAuthnSignature = {
  signature: Uint8Array
  clientDataJSON: Uint8Array
  authenticatorData: Uint8Array
}

type WebAuthnContextValue = {
  credential: WebAuthnCredential | null
  isOpen: boolean
  isSigningIn: boolean
  isCreating: boolean
  error: PresentedAppError | null
  open: () => void
  close: () => void
  signIn: () => Promise<void>
  createNew: (passkeyName: string) => Promise<void>
  signMessage: (challenge: Uint8Array) => Promise<WebAuthnSignature>
  signOut: () => void
}

const webAuthnCredentialKey = 'bucket:webauthn:credential'
const webAuthnKnownCredentialsKey = 'bucket:webauthn:credentials'
const legacyWebAuthnCredentialKey = 'bucket:webauthn:credential'
const legacyWebAuthnKnownCredentialsKey = 'bucket:webauthn:credentials'

function getStoredLocalStorageItem(key: string, legacyKey: string) {
  const value = localStorage.getItem(key) ?? localStorage.getItem(legacyKey)
  if (value && localStorage.getItem(key) !== value) {
    localStorage.setItem(key, value)
    localStorage.removeItem(legacyKey)
  }
  return value
}

const WebAuthnContext =
  createContextOrThrow<WebAuthnContextValue>('WebAuthnContext')

function normalizePasskeyError(
  error: unknown,
  fallback: { reason: WalletReason; userMessage?: string },
) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return createWalletAppError({
      reason: 'SIGN_REJECTED',
    })
  }

  return normalizeWalletError(error, fallback)
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

function parseWebAuthnCredentialValue(
  value: unknown,
): WebAuthnCredential | null {
  if (value === null || typeof value !== 'object') return null

  const candidate = value as Record<string, unknown>
  if (typeof candidate.rawId !== 'string') return null
  if (typeof candidate.publicKey !== 'string') return null
  if (
    !candidate.publicKey.startsWith('p256:') &&
    !candidate.publicKey.startsWith('ed25519:')
  ) {
    return null
  }

  const hostname =
    typeof candidate.hostname === 'string' ? candidate.hostname : undefined

  return { rawId: candidate.rawId, publicKey: candidate.publicKey, hostname }
}

function parseStoredWebAuthnCredential(raw: string): WebAuthnCredential | null {
  try {
    return parseWebAuthnCredentialValue(JSON.parse(raw))
  } catch {
    return null
  }
}

function parseStoredWebAuthnCredentials(
  raw: string,
): Array<WebAuthnCredential> {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(parseWebAuthnCredentialValue)
      .filter((c): c is WebAuthnCredential => c !== null)
  } catch {
    return []
  }
}

function isPasskeySupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    window.isSecureContext === true &&
    typeof navigator.credentials !== 'undefined'
  )
}

function getRelayingPartyId() {
  if (typeof window === 'undefined') return 'localhost'
  const hostname = window.location.hostname
  if (!hostname) return 'localhost'
  return getRelyingPartyIdFromHostname(hostname)
}

function formatPublicKey(rawPublicKey: Uint8Array, algorithm: number): string {
  switch (algorithm) {
    case -7:
      return `p256:${base58.encode(rawPublicKey)}`
    case -8:
      return `ed25519:${base58.encode(rawPublicKey)}`
    default:
      throw new Error(`Unsupported public key algorithm ${algorithm}`)
  }
}

async function parseECDSAPublicKey(
  publicKeySpki: ArrayBuffer,
  namedCurve: 'P-256',
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'spki',
    publicKeySpki,
    { name: 'ECDSA', namedCurve },
    true,
    ['verify'],
  )

  const rawKey = await crypto.subtle.exportKey('raw', cryptoKey)
  const rawKeyArray = new Uint8Array(rawKey)
  if (rawKeyArray.length !== 65) {
    throw new Error(
      `Invalid public key size for ECDSA curve, expected 65 bytes but got ${rawKeyArray.length}`,
    )
  }

  const x = rawKeyArray.slice(1, 33)
  const y = rawKeyArray.slice(33, 65)
  return new Uint8Array([...x, ...y])
}

function parseEd25519PublicKey(publicKeySpki: ArrayBuffer): Uint8Array {
  const rawKeyArray = new Uint8Array(publicKeySpki).slice(12)
  if (rawKeyArray.length !== 32) {
    throw new Error(`Invalid Ed25519 public key length: ${rawKeyArray.length}`)
  }
  return rawKeyArray
}

type CborValue =
  | number
  | string
  | Uint8Array
  | Array<CborValue>
  | Map<CborValue, CborValue>

function decodeCborItem(
  bytes: Uint8Array,
  startOffset: number,
): { value: CborValue; offset: number } {
  if (startOffset >= bytes.length) {
    throw new Error('CBOR: unexpected end of input')
  }

  const initial = bytes[startOffset]
  const majorType = initial >> 5
  const additionalInfo = initial & 0x1f

  const readLength = (): { length: number; offset: number } => {
    if (additionalInfo < 24) {
      return { length: additionalInfo, offset: startOffset + 1 }
    }
    if (additionalInfo === 24) {
      if (startOffset + 1 >= bytes.length) {
        throw new Error('CBOR: invalid uint8 length')
      }
      const v = bytes[startOffset + 1]
      return { length: v, offset: startOffset + 2 }
    }
    if (additionalInfo === 25) {
      if (startOffset + 2 >= bytes.length) {
        throw new Error('CBOR: invalid uint16 length')
      }
      const a = bytes[startOffset + 1]
      const b = bytes[startOffset + 2]
      return { length: (a << 8) | b, offset: startOffset + 3 }
    }
    if (additionalInfo === 26) {
      if (startOffset + 4 >= bytes.length) {
        throw new Error('CBOR: invalid uint32 length')
      }
      const a = bytes[startOffset + 1]
      const b = bytes[startOffset + 2]
      const c = bytes[startOffset + 3]
      const d = bytes[startOffset + 4]
      const len = a * 2 ** 24 + (b << 16) + (c << 8) + d
      return { length: len, offset: startOffset + 5 }
    }
    throw new Error(`CBOR: unsupported additionalInfo ${additionalInfo}`)
  }

  const decodeUnsigned = (): { value: number; offset: number } => {
    const { length, offset } = readLength()
    return { value: length, offset }
  }

  if (majorType === 0) {
    const { value, offset } = decodeUnsigned()
    return { value, offset }
  }

  if (majorType === 1) {
    const { value, offset } = decodeUnsigned()
    return { value: -1 - value, offset }
  }

  if (majorType === 2) {
    const { length, offset } = readLength()
    const end = offset + length
    if (end > bytes.length) throw new Error('CBOR: byte string out of bounds')
    return { value: bytes.slice(offset, end), offset: end }
  }

  if (majorType === 3) {
    const { length, offset } = readLength()
    const end = offset + length
    if (end > bytes.length) throw new Error('CBOR: text string out of bounds')
    const str = new TextDecoder().decode(bytes.slice(offset, end))
    return { value: str, offset: end }
  }

  if (majorType === 4) {
    const { length, offset } = readLength()
    const items: Array<CborValue> = []
    let cursor = offset
    for (let i = 0; i < length; i++) {
      const decoded = decodeCborItem(bytes, cursor)
      items.push(decoded.value)
      cursor = decoded.offset
    }
    return { value: items, offset: cursor }
  }

  if (majorType === 5) {
    const { length, offset } = readLength()
    const map = new Map<CborValue, CborValue>()
    let cursor = offset
    for (let i = 0; i < length; i++) {
      const k = decodeCborItem(bytes, cursor)
      const v = decodeCborItem(bytes, k.offset)
      map.set(k.value, v.value)
      cursor = v.offset
    }
    return { value: map, offset: cursor }
  }

  if (majorType === 6) {
    const { offset } = readLength()
    return decodeCborItem(bytes, offset)
  }

  throw new Error(`CBOR: unsupported major type ${majorType}`)
}

function decodeCbor(bytes: Uint8Array): CborValue {
  const decoded = decodeCborItem(bytes, 0)
  return decoded.value
}

function parsePublicKeyFromAttestationObject(credential: PublicKeyCredential): {
  publicKey: Uint8Array
  algorithm: number
} {
  const response = credential.response as AuthenticatorAttestationResponse
  const attestationObject = response.attestationObject
  const decoded = decodeCbor(new Uint8Array(attestationObject))
  if (!(decoded instanceof Map)) {
    throw new Error('CBOR: expected map in attestationObject')
  }

  const authData = decoded.get('authData')
  if (!(authData instanceof Uint8Array)) {
    throw new Error('CBOR: missing authData')
  }

  if (authData.length < 37) {
    throw new Error('Authenticator data too short')
  }

  const flags = authData[32]
  if ((flags & 0x40) === 0) {
    throw new Error('Missing attested credential data')
  }

  let offset = 37
  offset += 16 // aaguid

  if (offset + 2 > authData.length) {
    throw new Error('Malformed credential ID length')
  }
  const view = new DataView(
    authData.buffer,
    authData.byteOffset,
    authData.byteLength,
  )
  const credentialIdLength = view.getUint16(offset, false)
  offset += 2

  offset += credentialIdLength
  if (offset >= authData.length) {
    throw new Error('Missing credentialPublicKey')
  }

  const coseDecoded = decodeCborItem(authData, offset)
  const coseKey = coseDecoded.value
  if (!(coseKey instanceof Map)) {
    throw new Error('CBOR: expected map for credentialPublicKey')
  }

  const algorithm = coseKey.get(3)
  if (typeof algorithm !== 'number') {
    throw new Error('CBOR: missing public key algorithm')
  }

  switch (algorithm) {
    case -7: {
      const x = coseKey.get(-2)
      const y = coseKey.get(-3)
      if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) {
        throw new Error('CBOR: invalid P-256 public key')
      }
      const publicKey = new Uint8Array([...x, ...y])
      if (publicKey.length !== 64) {
        throw new Error(`Invalid P-256 public key length: ${publicKey.length}`)
      }
      return { publicKey, algorithm }
    }
    case -8: {
      const x = coseKey.get(-2)
      if (!(x instanceof Uint8Array)) {
        throw new Error('CBOR: invalid Ed25519 public key')
      }
      if (x.length !== 32) {
        throw new Error(`Invalid Ed25519 public key length: ${x.length}`)
      }
      return { publicKey: x, algorithm }
    }
    default:
      throw new Error(`Unsupported algorithm: ${algorithm}`)
  }
}

async function extractCredentialPublicKey(
  credential: PublicKeyCredential,
): Promise<{ publicKey: Uint8Array; algorithm: number }> {
  const response = credential.response as unknown as {
    getPublicKey?: () => ArrayBuffer | null
    getPublicKeyAlgorithm?: () => number
  }

  try {
    if (
      typeof response.getPublicKey !== 'function' ||
      typeof response.getPublicKeyAlgorithm !== 'function'
    ) {
      throw new Error('Missing getPublicKey()/getPublicKeyAlgorithm()')
    }

    const publicKeyBuffer = response.getPublicKey()
    const algorithm = response.getPublicKeyAlgorithm()
    if (!publicKeyBuffer || typeof algorithm !== 'number') {
      throw new Error('Missing getPublicKey()/getPublicKeyAlgorithm()')
    }

    switch (algorithm) {
      case -7:
        return {
          publicKey: await parseECDSAPublicKey(publicKeyBuffer, 'P-256'),
          algorithm,
        }
      case -8:
        return { publicKey: parseEd25519PublicKey(publicKeyBuffer), algorithm }
      default:
        throw new Error(`Unsupported algorithm: ${algorithm}`)
    }
  } catch {
    return parsePublicKeyFromAttestationObject(credential)
  }
}

export function WebAuthnProvider({ children }: PropsWithChildren) {
  const [credential, setCredential] = useState<WebAuthnCredential | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<PresentedAppError | null>(null)

  const persistCredential = useCallback((next: WebAuthnCredential | null) => {
    try {
      if (!next) {
        localStorage.removeItem(webAuthnCredentialKey)
        return
      }
      localStorage.setItem(webAuthnCredentialKey, JSON.stringify(next))
    } catch {
      // no-op
    }
  }, [])

  const persistKnownCredentials = useCallback(
    (credentials: Array<WebAuthnCredential>) => {
      try {
        localStorage.setItem(
          webAuthnKnownCredentialsKey,
          JSON.stringify(credentials),
        )
      } catch {
        // no-op
      }
    },
    [],
  )

  useEffect(() => {
    try {
      const raw = getStoredLocalStorageItem(
        webAuthnCredentialKey,
        legacyWebAuthnCredentialKey,
      )
      if (!raw) return
      const parsed = parseStoredWebAuthnCredential(raw)
      if (parsed) {
        setCredential(parsed)

        const knownRaw = getStoredLocalStorageItem(
          webAuthnKnownCredentialsKey,
          legacyWebAuthnKnownCredentialsKey,
        )
        const known = knownRaw ? parseStoredWebAuthnCredentials(knownRaw) : []
        const next = [parsed, ...known.filter((c) => c.rawId !== parsed.rawId)]
        persistKnownCredentials(next)
      }
    } catch {
      // no-op
    }
  }, [persistKnownCredentials])

  const open = useCallback(() => {
    setError(null)
    setIsOpen(true)
  }, [])

  const close = useCallback(() => {
    setIsOpen(false)
  }, [])

  const signOut = useCallback(() => {
    setCredential(null)
    persistCredential(null)
  }, [persistCredential])

  const signIn = useCallback(async () => {
    if (!isPasskeySupported()) {
      setError(
        presentAppError(
          createWalletAppError({
            reason: 'PASSKEY_UNSUPPORTED_ENVIRONMENT',
            userMessage:
              'Passkeys require HTTPS (or localhost) and a compatible browser.',
          }),
        ),
      )
      return
    }

    setError(null)
    setIsSigningIn(true)
    try {
      const rpId = getRelayingPartyId()
      const assertion = await navigator.credentials.get({
        publicKey: {
          rpId,
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [],
          timeout: 60_000,
        },
      })

      if (!assertion || assertion.type !== 'public-key') {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage: 'No passkey selected.',
          }),
        )
      }

      const pkCredential = assertion as PublicKeyCredential
      const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

      const knownRaw = getStoredLocalStorageItem(
        webAuthnKnownCredentialsKey,
        legacyWebAuthnKnownCredentialsKey,
      )
      const known = knownRaw ? parseStoredWebAuthnCredentials(knownRaw) : []

      if (known.length === 0) {
        throw toWalletError(
          createWalletAppError({
            reason: 'PASSKEY_NOT_FOUND',
            userMessage: 'No passkeys found. Create a new passkey first.',
          }),
        )
      }

      const match = known.find((c) => c.rawId === rawId)
      if (!match) {
        throw toWalletError(
          createWalletAppError({
            reason: 'PASSKEY_NOT_LINKED',
            userMessage:
              'This passkey is not linked. Create a new passkey on this site first.',
          }),
        )
      }

      const next: WebAuthnCredential = { ...match, hostname: rpId }
      setCredential(next)
      persistCredential(next)
      persistKnownCredentials([
        next,
        ...known.filter((c) => c.rawId !== next.rawId),
      ])
      setIsOpen(false)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsOpen(false)
        return
      }
      setError(
        presentAppError(
          normalizePasskeyError(err, {
            reason: 'SIGN_FAILED',
            userMessage: 'Passkey sign-in failed. Try again.',
          }),
        ),
      )
    } finally {
      setIsSigningIn(false)
    }
  }, [persistCredential, persistKnownCredentials])

  const createNew = useCallback(
    async (passkeyName: string) => {
      if (!isPasskeySupported()) {
        setError(
          presentAppError(
            createWalletAppError({
              reason: 'PASSKEY_UNSUPPORTED_ENVIRONMENT',
              userMessage:
                'Passkeys require HTTPS (or localhost) and a compatible browser.',
            }),
          ),
        )
        return
      }

      setError(null)
      setIsCreating(true)
      try {
        const formattedDate = formatLocalMonthDayTime(new Date())

        const rpId = getRelayingPartyId()
        const created = await navigator.credentials.create({
          publicKey: {
            rp: { name: rpId, id: rpId },
            user: {
              id: crypto.getRandomValues(new Uint8Array(32)),
              name: `${passkeyName} (${formattedDate})`,
              displayName: passkeyName,
            },
            pubKeyCredParams: [
              { type: 'public-key', alg: -8 },
              { type: 'public-key', alg: -7 },
            ],
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            authenticatorSelection: {
              requireResidentKey: true,
              residentKey: 'required',
              userVerification: 'preferred',
            },
            timeout: 60_000,
            attestation: 'direct',
          },
        })

        if (!created || created.type !== 'public-key') {
          throw toWalletError(
            createWalletAppError({
              reason: 'SIGN_FAILED',
              userMessage: 'Passkey creation failed. Try again.',
            }),
          )
        }

        const pkCredential = created as PublicKeyCredential
        const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

        const { publicKey, algorithm } =
          await extractCredentialPublicKey(pkCredential)

        const next: WebAuthnCredential = {
          rawId,
          publicKey: formatPublicKey(publicKey, algorithm),
          hostname: rpId,
        }

        const knownRaw = getStoredLocalStorageItem(
          webAuthnKnownCredentialsKey,
          legacyWebAuthnKnownCredentialsKey,
        )
        const known = knownRaw ? parseStoredWebAuthnCredentials(knownRaw) : []
        persistKnownCredentials([
          next,
          ...known.filter((c) => c.rawId !== next.rawId),
        ])

        setCredential(next)
        persistCredential(next)
        setIsOpen(false)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setIsOpen(false)
          return
        }
        setError(
          presentAppError(
            normalizePasskeyError(err, {
              reason: 'SIGN_FAILED',
              userMessage: 'Passkey creation failed. Try again.',
            }),
          ),
        )
      } finally {
        setIsCreating(false)
      }
    },
    [persistCredential, persistKnownCredentials],
  )

  const signMessage = useCallback(
    async (challenge: Uint8Array): Promise<WebAuthnSignature> => {
      if (!isPasskeySupported()) {
        throw toWalletError(
          createWalletAppError({
            reason: 'PASSKEY_UNSUPPORTED_ENVIRONMENT',
            userMessage:
              'Passkeys require HTTPS (or localhost) and a compatible browser.',
          }),
        )
      }
      if (!credential) {
        throw toWalletError(
          createWalletAppError({
            reason: 'PASSKEY_NOT_LINKED',
            userMessage: 'Sign in with passkey first.',
          }),
        )
      }

      try {
        const rpId = credential.hostname ?? getRelayingPartyId()
        const challengeBuf = toArrayBuffer(challenge)
        const rawIdBuf = toArrayBuffer(base58.decode(credential.rawId))
        const assertion = await navigator.credentials.get({
          publicKey: {
            rpId,
            challenge: challengeBuf,
            allowCredentials: [{ id: rawIdBuf, type: 'public-key' }],
            timeout: 60_000,
          },
        })

        if (!assertion || assertion.type !== 'public-key') {
          throw toWalletError(
            createWalletAppError({
              reason: 'SIGN_FAILED',
              userMessage: 'Passkey signing failed. Try again.',
            }),
          )
        }

        const pkCredential = assertion as PublicKeyCredential
        const response = pkCredential.response as AuthenticatorAssertionResponse

        return {
          signature: new Uint8Array(response.signature),
          clientDataJSON: new Uint8Array(response.clientDataJSON),
          authenticatorData: new Uint8Array(response.authenticatorData),
        }
      } catch (error) {
        throw toWalletError(
          normalizePasskeyError(error, {
            reason: 'SIGN_FAILED',
            userMessage: 'Passkey signing failed. Try again.',
          }),
        )
      }
    },
    [credential],
  )

  const value = useMemo(
    () => ({
      credential,
      isOpen,
      isSigningIn,
      isCreating,
      error,
      open,
      close,
      signIn,
      createNew,
      signMessage,
      signOut,
    }),
    [
      close,
      createNew,
      credential,
      error,
      isCreating,
      isOpen,
      isSigningIn,
      open,
      signIn,
      signMessage,
      signOut,
    ],
  )

  return (
    <WebAuthnContext.Provider value={value}>
      {children}
    </WebAuthnContext.Provider>
  )
}

export function useWebAuthn() {
  return WebAuthnContext.use()
}

export function useWebAuthnChain(): {
  state: WalletState | null
  connect: () => void
  disconnect: () => void
  credential: WebAuthnCredential | null
  signMessage: (challenge: Uint8Array) => Promise<WebAuthnSignature>
} {
  const webauthn = useWebAuthn()
  const state = useMemo<WalletState | null>(() => {
    if (!webauthn.credential) return null
    return {
      address: webauthn.credential.publicKey,
      displayAddress: webauthn.credential.publicKey,
      chainType: 'webauthn',
    }
  }, [webauthn.credential])

  return {
    state,
    connect: webauthn.open,
    disconnect: webauthn.signOut,
    credential: webauthn.credential,
    signMessage: webauthn.signMessage,
  }
}
