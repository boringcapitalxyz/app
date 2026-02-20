import { ConnectWalletInner } from './connect-wallet/ConnectWalletInner'
import { WebAuthnDialog } from './connect-wallet/WebAuthnDialog'
import { useAccount, useWallet } from '@/client/integrations/wallet'

import '@solana/wallet-adapter-react-ui/styles.css'

export default function ConnectWalletClient({
  openSignal,
}: {
  openSignal?: number
}) {
  const account = useAccount()
  const { isReady } = useWallet()

  return (
    <>
      <ConnectWalletInner openSignal={openSignal} />
      {isReady && account.mode !== 'viewAs' ? <WebAuthnDialog /> : null}
    </>
  )
}
