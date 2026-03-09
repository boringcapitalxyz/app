import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { ChainType } from '@/client/integrations/wallet'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'

import {
  createClientAppError,
  toAppErrorError,
} from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { deriveIntentsUserId } from '@/client/integrations/wallet/shared/intentsUserId'
import { signWalletSigningRequest } from '@/client/integrations/wallet/shared/signingRequests'
import { presentAppError } from '@/client/ui/state/errorPresenter'

type AuthChainType = Extract<ChainType, 'evm' | 'solana' | 'near' | 'webauthn'>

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

function buildLocalAuthError(args: {
  domain: 'AUTH' | 'WALLET'
  reason: 'VIEW_MODE_READ_ONLY' | 'NOT_CONNECTED' | 'CHAIN_UNSUPPORTED'
  userMessage?: string
}): Error & {
  appError: ReturnType<typeof createClientAppError>
} {
  return toAppErrorError(
    createClientAppError({
      domain: args.domain,
      reason: args.reason,
      userMessage: args.userMessage,
    }),
  )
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
  loginError: PresentedAppError | null
  isLoggingIn: boolean
  isLoggingOut: boolean
} {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const account = useAccount()
  const wallet = useWallet()
  const isReadOnlyViewMode = account.mode === 'viewAs'

  const [loginError, setLoginError] = useState<PresentedAppError | null>(null)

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
  const meQuery = useQuery({
    ...meQueryOptions,
    enabled: !isReadOnlyViewMode,
  })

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

  const session = (
    isReadOnlyViewMode ? null : (meQuery.data?.session ?? null)
  ) as {
    intentsUserId: string
    chainType: AuthChainType
    address: string
  } | null

  const canLoginWithWallet = Boolean(
    !isReadOnlyViewMode &&
    wallet.state.chainType &&
    wallet.state.address &&
    isAuthChainType(wallet.state.chainType),
  )

  useEffect(() => {
    if (isReadOnlyViewMode) return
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
  }, [
    isReadOnlyViewMode,
    logoutMutation,
    session,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const login = useCallback(async () => {
    setLoginError(null)
    challengeMutation.reset()
    loginMutation.reset()

    try {
      if (!account.canAuthenticate) {
        throw buildLocalAuthError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage:
            'Read-only view mode is active. Close view mode to verify this wallet.',
        })
      }

      const chainType = wallet.state.chainType
      const address = wallet.state.address

      if (!chainType || !address) {
        throw buildLocalAuthError({
          domain: 'WALLET',
          reason: 'NOT_CONNECTED',
        })
      }

      if (!isAuthChainType(chainType)) {
        throw buildLocalAuthError({
          domain: 'WALLET',
          reason: 'CHAIN_UNSUPPORTED',
          userMessage:
            'App login is supported only for EVM, Solana, NEAR, and Passkey wallets.',
        })
      }

      const challenge = await challengeMutation.mutateAsync({
        userChainType: chainType,
        userAddress: address,
      })

      const signedMessage = await signWalletSigningRequest(
        wallet,
        challenge.signingRequest,
      )

      await loginMutation.mutateAsync({
        challengeId: challenge.challengeId,
        user: challenge.user,
        signedMessage,
      })
    } catch (err) {
      const error = presentAppError(err)
      setLoginError(error)
      throw toAppErrorError(error.appError)
    }
  }, [account.canAuthenticate, challengeMutation, loginMutation, wallet])

  const logout = useCallback(async () => {
    if (isReadOnlyViewMode) return
    await logoutMutation.mutateAsync()
  }, [isReadOnlyViewMode, logoutMutation])

  return {
    session,
    isLoading: !isReadOnlyViewMode && meQuery.isLoading,
    isLoggedIn: Boolean(session),
    canLoginWithWallet,
    login,
    logout,
    loginError,
    isLoggingIn:
      !isReadOnlyViewMode &&
      (challengeMutation.isPending || loginMutation.isPending),
    isLoggingOut: !isReadOnlyViewMode && logoutMutation.isPending,
  }
}
