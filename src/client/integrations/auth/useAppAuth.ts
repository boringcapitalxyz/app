import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { base64 } from '@scure/base'

import type { ChainType } from '@/client/integrations/wallet'

import { useTRPC } from '@/client/integrations/trpc/react'
import { useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'

type AuthChainType = Extract<ChainType, 'evm' | 'solana' | 'near' | 'webauthn'>

type SignedMessageInput =
  | { messageType: 'ERC191'; message: string; signature: string }
  | { messageType: 'SOLANA'; message: string; signature: string }
  | {
      messageType: 'NEP413'
      message: string
      recipient: string
      nonce: string
      publicKey: string
      signature: string
    }
  | {
      messageType: 'WEBAUTHN'
      payload: string
      signature: {
        signature: string
        clientDataJSON: string
        authenticatorData: string
      }
    }

function isAuthChainType(
  chainType: ChainType | undefined,
): chainType is AuthChainType {
  return (
    chainType === 'evm' ||
    chainType === 'solana' ||
    chainType === 'near' ||
    chainType === 'webauthn'
  )
}

function normalizeAddress(chainType: AuthChainType, address: string): string {
  const trimmed = address.trim()
  if (chainType === 'evm' || chainType === 'near') return trimmed.toLowerCase()
  return trimmed
}

function errorToString(err: unknown): string {
  if (typeof err === 'string') return err
  if (err instanceof Error) return err.message
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

type MeQueryData = {
  session: {
    intentsUserId: string
    chainType: AuthChainType
    address: string
  } | null
}

export function useAppAuth(): {
  session: {
    intentsUserId: string
    chainType: AuthChainType
    address: string
  } | null
  isLoading: boolean
  isLoggedIn: boolean
  canLoginWithWallet: boolean
  login: () => Promise<void>
  logout: () => Promise<void>
  loginError: string | null
  isLoggingIn: boolean
  isLoggingOut: boolean
} {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const wallet = useWallet()

  const [loginErrorMessage, setLoginErrorMessage] = useState<string | null>(
    null,
  )

  const meQueryOptions = useMemo(
    () => ({
      ...trpc.auth.me.queryOptions(),
      // The server-side render doesn't have access to the browser's HttpOnly
      // cookie, so always refetch on mount to reconcile session state after a
      // hard refresh.
      refetchOnMount: 'always' as const,
    }),
    [trpc],
  )
  const meQuery = useQuery(meQueryOptions)

  const previousMeForLogoutRef = useRef<MeQueryData | undefined>(undefined)
  const logoutMutation = useMutation({
    ...trpc.auth.logout.mutationOptions(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: meQueryOptions.queryKey })

      previousMeForLogoutRef.current = queryClient.getQueryData<MeQueryData>(
        meQueryOptions.queryKey,
      )

      queryClient.setQueryData<MeQueryData>(meQueryOptions.queryKey, {
        session: null,
      })

      return undefined
    },
    onError: () => {
      const previousMe = previousMeForLogoutRef.current
      previousMeForLogoutRef.current = undefined

      if (previousMe === undefined) {
        queryClient.removeQueries({ queryKey: meQueryOptions.queryKey })
        return
      }

      queryClient.setQueryData(meQueryOptions.queryKey, previousMe)
    },
    onSuccess: async () => {
      previousMeForLogoutRef.current = undefined
      await queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey })
    },
  })

  const challengeMutation = useMutation({
    ...trpc.auth.challenge.mutationOptions(),
  })

  const previousMeForLoginRef = useRef<MeQueryData | undefined>(undefined)
  const loginMutation = useMutation({
    ...trpc.auth.login.mutationOptions(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: meQueryOptions.queryKey })

      previousMeForLoginRef.current = queryClient.getQueryData<MeQueryData>(
        meQueryOptions.queryKey,
      )

      const chainType = wallet.state.chainType
      const address = wallet.state.address
      if (chainType && address && isAuthChainType(chainType)) {
        const intentsUserId = deriveIntentsUserId({ chainType, address })
        if (intentsUserId) {
          queryClient.setQueryData<MeQueryData>(meQueryOptions.queryKey, {
            session: {
              intentsUserId,
              chainType,
              address: normalizeAddress(chainType, address),
            },
          })
        }
      }

      return undefined
    },
    onError: () => {
      const previousMe = previousMeForLoginRef.current
      previousMeForLoginRef.current = undefined

      if (previousMe === undefined) {
        queryClient.removeQueries({ queryKey: meQueryOptions.queryKey })
        return
      }

      queryClient.setQueryData(meQueryOptions.queryKey, previousMe)
    },
    onSuccess: async (data) => {
      queryClient.setQueryData<MeQueryData>(meQueryOptions.queryKey, {
        session: data.session as MeQueryData['session'],
      })

      previousMeForLoginRef.current = undefined
      await queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey })
    },
  })

  const session = (meQuery.data?.session ?? null) as {
    intentsUserId: string
    chainType: AuthChainType
    address: string
  } | null

  const canLoginWithWallet = Boolean(
    wallet.state.chainType &&
    wallet.state.address &&
    isAuthChainType(wallet.state.chainType),
  )

  useEffect(() => {
    if (!session) return
    if (!wallet.state.chainType || !wallet.state.address) return
    if (!isAuthChainType(wallet.state.chainType)) return

    if (session.chainType !== wallet.state.chainType) {
      void logoutMutation.mutateAsync()
      return
    }

    const normalizedSession = normalizeAddress(
      session.chainType,
      session.address,
    )
    const normalizedWallet = normalizeAddress(
      wallet.state.chainType,
      wallet.state.address,
    )

    if (normalizedSession !== normalizedWallet) {
      void logoutMutation.mutateAsync()
    }
  }, [logoutMutation, session, wallet.state.address, wallet.state.chainType])

  const login = useCallback(async () => {
    setLoginErrorMessage(null)
    challengeMutation.reset()
    loginMutation.reset()

    try {
      const chainType = wallet.state.chainType
      const address = wallet.state.address

      if (!chainType || !address) {
        throw new Error('Connect a wallet first.')
      }

      if (!isAuthChainType(chainType)) {
        throw new Error(
          'App login is supported only for EVM, Solana, NEAR, and Passkey wallets.',
        )
      }

      const challenge = await challengeMutation.mutateAsync({
        userChainType: chainType,
        userAddress: address,
      })

      const req = challenge.signingRequest

      let signedMessage: SignedMessageInput

      switch (req.messageType) {
        case 'ERC191': {
          const res = await wallet.signMessage({
            chainType: 'evm',
            message: req.message,
          })
          if (res.chainType !== 'evm')
            throw new Error('EVM wallet signing failed.')
          signedMessage = {
            messageType: 'ERC191',
            message: req.message,
            signature: res.signature,
          }
          break
        }

        case 'SOLANA': {
          const messageBytes = base64.decode(req.message)
          const res = await wallet.signMessage({
            chainType: 'solana',
            message: messageBytes,
          })
          if (res.chainType !== 'solana') {
            throw new Error('Solana wallet signing failed.')
          }
          signedMessage = {
            messageType: 'SOLANA',
            message: req.message,
            signature: base64.encode(res.signature),
          }
          break
        }

        case 'NEP413': {
          const nonceBytes = base64.decode(req.nonce)
          const res = await wallet.signMessage({
            chainType: 'near',
            message: req.message,
            recipient: req.recipient,
            nonce: nonceBytes,
          })
          if (res.chainType !== 'near') {
            throw new Error('NEAR wallet signing failed.')
          }
          signedMessage = {
            messageType: 'NEP413',
            message: req.message,
            recipient: req.recipient,
            nonce: req.nonce,
            publicKey: res.publicKey,
            signature: res.signature,
          }
          break
        }

        case 'WEBAUTHN': {
          const challengeBytes = base64.decode(req.challenge)
          const res = await wallet.signMessage({
            chainType: 'webauthn',
            challenge: challengeBytes,
          })
          if (res.chainType !== 'webauthn') {
            throw new Error('Passkey signing failed.')
          }
          signedMessage = {
            messageType: 'WEBAUTHN',
            payload: req.payload,
            signature: {
              signature: base64.encode(res.signature.signature),
              clientDataJSON: base64.encode(res.signature.clientDataJSON),
              authenticatorData: base64.encode(res.signature.authenticatorData),
            },
          }
          break
        }
      }

      await loginMutation.mutateAsync({
        challengeId: challenge.challengeId,
        user: challenge.user,
        signedMessage,
      })
    } catch (err) {
      setLoginErrorMessage(errorToString(err))
      throw err
    }
  }, [challengeMutation, loginMutation, wallet])

  const logout = useCallback(async () => {
    await logoutMutation.mutateAsync()
  }, [logoutMutation])

  return {
    session,
    isLoading: meQuery.isLoading,
    isLoggedIn: Boolean(session),
    canLoginWithWallet,
    login,
    logout,
    loginError: loginErrorMessage,
    isLoggingIn: challengeMutation.isPending || loginMutation.isPending,
    isLoggingOut: logoutMutation.isPending,
  }
}
