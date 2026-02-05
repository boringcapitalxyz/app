import { createConfig, http } from 'wagmi'
import {
  arbitrum,
  avalanche,
  base,
  bsc,
  gnosis,
  mainnet,
  optimism,
  polygon,
} from 'wagmi/chains'
import { coinbaseWallet, injected, walletConnect } from 'wagmi/connectors'

import { WALLETCONNECT_PROJECT_ID } from '@/client/integrations/wallet/shared/walletConnect'

export const EVM_CHAIN_ID_BY_SLUG: Record<string, number> = {
  eth: mainnet.id,
  base: base.id,
  arb: arbitrum.id,
  op: optimism.id,
  bsc: bsc.id,
  pol: polygon.id,
  avax: avalanche.id,
  gnosis: gnosis.id,
}

export const wagmiConfig = createConfig({
  chains: [mainnet, base, arbitrum, optimism, bsc, polygon, avalanche, gnosis],
  connectors: [
    WALLETCONNECT_PROJECT_ID
      ? walletConnect({
          projectId: WALLETCONNECT_PROJECT_ID,
          showQrModal: true,
          customStoragePrefix: 'bucket',
        })
      : null,
    coinbaseWallet({
      appName: 'Crypto Bucket Builder',
      preference: 'eoaOnly',
    }),
    injected(),
  ].filter((c): c is Exclude<typeof c, null> => c !== null),
  transports: {
    [mainnet.id]: http(),
    [base.id]: http(),
    [arbitrum.id]: http(),
    [optimism.id]: http(),
    [bsc.id]: http(),
    [polygon.id]: http(),
    [avalanche.id]: http(),
    [gnosis.id]: http(),
  },
})
