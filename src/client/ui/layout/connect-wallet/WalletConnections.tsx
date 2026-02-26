import { getChainMeta } from './helpers'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'

export function WalletConnections() {
  const account = useAccount()
  const { state, signOut } = useWallet()

  if (!state.address || !state.chainType) return null

  const meta = getChainMeta(state.chainType)
  const isViewAs = account.mode === 'viewAs'

  return (
    <div className="flex flex-col gap-2">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        Identity
      </div>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="text-t9 text-muted">
            Wallet:{' '}
            <span className="text-ink">
              <Address
                address={state.displayAddress ?? state.address}
                copyable
                copyValue={state.address}
              />
            </span>
          </div>

          <div className="flex items-center gap-2 text-t9 text-muted">
            <img src={meta.icon} alt="" className="h-4 w-4" />
            <span>{meta.label}</span>
            {isViewAs ? <span>· READ-ONLY VIEW</span> : null}
          </div>
        </div>

        <div className="shrink-0">
          {isViewAs ? (
            <button
              type="button"
              className="t-btn"
              onClick={account.clearViewAs}
            >
              CLOSE VIEW
            </button>
          ) : (
            <button
              type="button"
              className="t-btn"
              onClick={() => void signOut({ id: state.chainType! })}
            >
              DISCONNECT
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
