import { useCallback, useEffect, useMemo, useState } from 'react'

import { base58 } from '@scure/base'

import type { PropsWithChildren } from 'react'
import type { WalletState } from '../../context'
import { createContextOrThrow } from '@/client/integrations/wallet/shared/createContextOrThrow'

export type WebAuthnCredential = {
  publicKey: string
  rawId: string
  hostname?: string
}

type WebAuthnContextValue = {
  credential: WebAuthnCredential | null
  isOpen: boolean
  isSigningIn: boolean
  isCreating: boolean
  error: string | null
  open: () => void
  close: () => void
  signIn: () => Promise<void>
  createNew: (passkeyName: string) => Promise<void>
  signOut: () => void
}

const webAuthnCredentialKey = 'basket:webauthn:credential'

const WebAuthnContext =
  createContextOrThrow<WebAuthnContextValue>('WebAuthnContext')

function parseStoredWebAuthnCredential(raw: string): WebAuthnCredential | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return null

    const candidate = parsed as Record<string, unknown>
    if (typeof candidate.rawId !== 'string') return null
    if (typeof candidate.publicKey !== 'string') return null

    const hostname =
      typeof candidate.hostname === 'string' ? candidate.hostname : undefined

    return { rawId: candidate.rawId, publicKey: candidate.publicKey, hostname }
  } catch {
    return null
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

  const isIpv4 =
    /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) &&
    hostname.split('.').every((p) => {
      const n = Number(p)
      return Number.isInteger(n) && n >= 0 && n <= 255
    })
  if (isIpv4 || hostname === 'localhost') return hostname

  const parts = hostname.split('.')
  if (parts.length < 2) return hostname
  return parts.slice(-2).join('.')
}

export function WebAuthnProvider({ children }: PropsWithChildren) {
  const [credential, setCredential] = useState<WebAuthnCredential | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isSigningIn, setIsSigningIn] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  useEffect(() => {
    try {
      const raw = localStorage.getItem(webAuthnCredentialKey)
      if (!raw) return
      const parsed = parseStoredWebAuthnCredential(raw)
      if (parsed) setCredential(parsed)
    } catch {
      // no-op
    }
  }, [])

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
        'Passkeys require HTTPS (or localhost) and a compatible browser.',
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
        throw new Error('No passkey selected')
      }

      const pkCredential = assertion as PublicKeyCredential
      const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

      const next: WebAuthnCredential = {
        rawId,
        publicKey: rawId,
        hostname: rpId,
      }

      setCredential(next)
      persistCredential(next)
      setIsOpen(false)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsOpen(false)
        return
      }
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
    } finally {
      setIsSigningIn(false)
    }
  }, [persistCredential])

  const createNew = useCallback(
    async (passkeyName: string) => {
      if (!isPasskeySupported()) {
        setError(
          'Passkeys require HTTPS (or localhost) and a compatible browser.',
        )
        return
      }

      setError(null)
      setIsCreating(true)
      try {
        const formattedDate = new Date().toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })

        const rpId = getRelayingPartyId()
        const created = await navigator.credentials.create({
          publicKey: {
            rp: { name: rpId, id: rpId },
            user: {
              id: crypto.getRandomValues(new Uint8Array(32)),
              name: `${passkeyName} (${formattedDate})`,
              displayName: passkeyName,
            },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            authenticatorSelection: { userVerification: 'preferred' },
            timeout: 60_000,
          },
        })

        if (!created || created.type !== 'public-key') {
          throw new Error('Failed to create passkey')
        }

        const pkCredential = created as PublicKeyCredential
        const rawId = base58.encode(new Uint8Array(pkCredential.rawId))

        const next: WebAuthnCredential = {
          rawId,
          publicKey: rawId,
          hostname: rpId,
        }

        setCredential(next)
        persistCredential(next)
        setIsOpen(false)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setIsOpen(false)
          return
        }
        const msg = err instanceof Error ? err.message : String(err)
        setError(msg)
      } finally {
        setIsCreating(false)
      }
    },
    [persistCredential],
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
  }
}
