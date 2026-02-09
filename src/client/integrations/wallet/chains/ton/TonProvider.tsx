import { useMemo } from 'react'

import { TonConnectUIProvider } from '@tonconnect/ui-react'
import { TonConnect } from '@tonconnect/sdk'

import type { PropsWithChildren } from 'react'
import type { WalletConnectionSourceHTTP } from '@tonconnect/sdk'

export function TonProvider({ children }: PropsWithChildren) {
  const manifestUrl = useMemo(() => {
    return new URL(
      '/tonconnect-manifest.json',
      window.location.origin,
    ).toString()
  }, [])

  const connector = useMemo(() => {
    const tonConnect = new TonConnect({ manifestUrl })

    const connect = tonConnect.connect.bind(tonConnect)
    type ConnectParams = Parameters<typeof connect>

    tonConnect.connect = ((
      wallet: ConnectParams[0],
      request: ConnectParams[1],
    ) => {
      const preferredBridgeHosts = new Set([
        'bridge.tonapi.io',
        'connect.ton.org',
      ])
      const blockedBridgeHosts = new Set([
        'tc.nicegram.app',
        'bridge.mirai.app',
        'ton-connect.mytokenpocket.vip',
      ])

      const parseHost = (bridgeUrl: string): string | null => {
        try {
          return new URL(bridgeUrl).host
        } catch {
          return null
        }
      }

      const getPreferredBridges = (
        bridges: Array<Pick<WalletConnectionSourceHTTP, 'bridgeUrl'>>,
      ) => {
        return bridges.filter((bridge) => {
          const host = parseHost(bridge.bridgeUrl)
          return host ? preferredBridgeHosts.has(host) : false
        })
      }

      const stripBlockedBridges = (
        bridges: Array<Pick<WalletConnectionSourceHTTP, 'bridgeUrl'>>,
      ) => {
        return bridges.filter((bridge) => {
          const host = parseHost(bridge.bridgeUrl)
          return host ? !blockedBridgeHosts.has(host) : true
        })
      }

      if (Array.isArray(wallet)) {
        const preferred = getPreferredBridges(wallet)
        if (preferred.length) {
          return connect(preferred, request)
        }

        const filtered = stripBlockedBridges(wallet)
        return connect(filtered.length ? filtered : wallet, request)
      }

      if (typeof wallet === 'object' && 'bridgeUrl' in wallet) {
        const bridgeUrl = String(wallet.bridgeUrl)
        const host = parseHost(bridgeUrl)
        if (host && blockedBridgeHosts.has(host)) {
          return connect(
            {
              ...wallet,
              bridgeUrl: 'https://bridge.tonapi.io/bridge',
            },
            request,
          )
        }
      }

      return connect(wallet, request)
    }) as any

    return tonConnect
  }, [manifestUrl])

  return (
    <TonConnectUIProvider connector={connector}>
      {children}
    </TonConnectUIProvider>
  )
}
