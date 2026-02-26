import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  getCurrentLocationSearch,
  parseViewAsParam,
  readViewAsFromSearch,
  replaceCurrentViewAsInUrl,
  serializeViewAs,
  subscribeToLocationSearchChanges,
} from './viewAs'
import type { PropsWithChildren } from 'react'
import type { ViewAsIdentity } from './viewAs'
import type {
  WalletContextValue,
  WalletSignMessageParams,
  WalletState,
  WalletTransferParams,
} from '@/client/integrations/wallet/context'
import {
  WALLET_CONTEXT_FALLBACK,
  useConnectedWalletContext,
} from '@/client/integrations/wallet/context'

export const VIEW_AS_READ_ONLY_ERROR_MESSAGE =
  'Read-only view mode is active. Close view mode to use wallet actions.'

type AccountMode = 'wallet' | 'viewAs' | 'none'

export type AccountContextValue = {
  mode: AccountMode
  effectiveState: WalletState
  connectedWalletState: WalletState
  viewAs: ViewAsIdentity | null
  canSign: boolean
  canMutate: boolean
  canAuthenticate: boolean
  invalidViewAsMessage: string | null
  clearViewAs: () => void
  wallet: WalletContextValue
}

function buildReadOnlyWallet(args: {
  connectedWallet: WalletContextValue
  viewAsState: WalletState
}): WalletContextValue {
  const { connectedWallet, viewAsState } = args

  const rejectViewAsMode = () =>
    Promise.reject(new Error(VIEW_AS_READ_ONLY_ERROR_MESSAGE))

  return {
    ...connectedWallet,
    isReady: true,
    isLoading: false,
    state: viewAsState,
    statesByChain: viewAsState.chainType
      ? { [viewAsState.chainType]: viewAsState }
      : {},
    signIn: async () => {
      await rejectViewAsMode()
    },
    signOut: async () => {
      await rejectViewAsMode()
    },
    sendTransfer: async (_params: WalletTransferParams) => {
      await rejectViewAsMode()
      throw new Error(VIEW_AS_READ_ONLY_ERROR_MESSAGE)
    },
    signMessage: async (_params: WalletSignMessageParams) => {
      await rejectViewAsMode()
      throw new Error(VIEW_AS_READ_ONLY_ERROR_MESSAGE)
    },
  }
}

function useLocationSearch(initialSearch: string) {
  const [search, setSearch] = useState(initialSearch)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const onChange = () => {
      setSearch(window.location.search)
    }

    onChange()
    return subscribeToLocationSearchChanges(onChange)
  }, [])

  return search
}

const ACCOUNT_CONTEXT_FALLBACK: AccountContextValue = {
  mode: 'none',
  effectiveState: {},
  connectedWalletState: {},
  viewAs: null,
  canSign: false,
  canMutate: false,
  canAuthenticate: false,
  invalidViewAsMessage: null,
  clearViewAs() {},
  wallet: WALLET_CONTEXT_FALLBACK,
}

const AccountContext = createContext<AccountContextValue>(
  ACCOUNT_CONTEXT_FALLBACK,
)

type ResolvedViewAsSearchState = {
  rawFromSearch: string | null
  viewAs: ViewAsIdentity | null
  invalidMessage: string | null
}

function resolveViewAsSearchState(search: string): ResolvedViewAsSearchState {
  const rawFromSearch = readViewAsFromSearch(search)
  if (!rawFromSearch) {
    return {
      rawFromSearch: null,
      viewAs: null,
      invalidMessage: null,
    }
  }

  const parsed = parseViewAsParam(rawFromSearch)
  if (!parsed.value) {
    return {
      rawFromSearch,
      viewAs: null,
      invalidMessage: parsed.error ?? 'Invalid `viewAs` parameter.',
    }
  }

  const canonicalRaw = serializeViewAs(parsed.value)
  return {
    rawFromSearch,
    viewAs:
      parsed.value.raw === canonicalRaw
        ? parsed.value
        : { ...parsed.value, raw: canonicalRaw },
    invalidMessage: null,
  }
}

type AccountProviderProps = PropsWithChildren<{
  initialLocationSearch?: string
}>

export function AccountProvider({
  children,
  initialLocationSearch,
}: AccountProviderProps) {
  const connectedWallet = useConnectedWalletContext()
  const locationSearch = useLocationSearch(
    initialLocationSearch ?? getCurrentLocationSearch(),
  )

  const [persistedViewAs, setPersistedViewAs] = useState<ViewAsIdentity | null>(
    () => resolveViewAsSearchState(locationSearch).viewAs,
  )
  const [invalidViewAsMessage, setInvalidViewAsMessage] = useState<
    string | null
  >(() => resolveViewAsSearchState(locationSearch).invalidMessage)

  useEffect(() => {
    const searchToParse =
      typeof window === 'undefined' ? locationSearch : window.location.search
    const resolved = resolveViewAsSearchState(searchToParse)

    if (resolved.invalidMessage) {
      setPersistedViewAs(null)
      setInvalidViewAsMessage(resolved.invalidMessage)
      return
    }

    if (resolved.viewAs) {
      const resolvedViewAs = resolved.viewAs
      setInvalidViewAsMessage(null)
      setPersistedViewAs((prev) =>
        prev?.raw === resolvedViewAs.raw ? prev : resolvedViewAs,
      )
      if (resolved.rawFromSearch !== resolvedViewAs.raw) {
        replaceCurrentViewAsInUrl(resolvedViewAs.raw)
      }
      return
    }

    setInvalidViewAsMessage(null)
    if (persistedViewAs?.raw) {
      replaceCurrentViewAsInUrl(persistedViewAs.raw)
    }
  }, [locationSearch, persistedViewAs])

  const clearViewAs = useCallback(() => {
    setPersistedViewAs(null)
    setInvalidViewAsMessage(null)
    replaceCurrentViewAsInUrl(null)
  }, [])

  const mode: AccountMode = useMemo(() => {
    if (persistedViewAs) return 'viewAs'
    if (connectedWallet.state.address && connectedWallet.state.chainType) {
      return 'wallet'
    }
    return 'none'
  }, [
    connectedWallet.state.address,
    connectedWallet.state.chainType,
    persistedViewAs,
  ])

  const effectiveState: WalletState = useMemo(() => {
    if (!persistedViewAs) return connectedWallet.state
    return {
      chainType: persistedViewAs.chainType,
      address: persistedViewAs.address,
      displayAddress: persistedViewAs.address,
    }
  }, [connectedWallet.state, persistedViewAs])

  const wallet = useMemo<WalletContextValue>(() => {
    if (mode !== 'viewAs') return connectedWallet
    return buildReadOnlyWallet({
      connectedWallet,
      viewAsState: effectiveState,
    })
  }, [connectedWallet, effectiveState, mode])

  const value = useMemo<AccountContextValue>(() => {
    const canMutate = mode !== 'viewAs'
    return {
      mode,
      effectiveState,
      connectedWalletState: connectedWallet.state,
      viewAs: persistedViewAs,
      canSign: canMutate,
      canMutate,
      canAuthenticate: canMutate,
      invalidViewAsMessage,
      clearViewAs,
      wallet,
    }
  }, [
    clearViewAs,
    connectedWallet.state,
    effectiveState,
    invalidViewAsMessage,
    mode,
    persistedViewAs,
    wallet,
  ])

  return (
    <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
  )
}

export function useAccount(): AccountContextValue {
  return useContext(AccountContext)
}

export function useAccountWallet(): WalletContextValue {
  return useAccount().wallet
}
