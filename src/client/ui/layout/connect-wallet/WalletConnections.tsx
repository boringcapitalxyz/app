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
    <div className="flex flex-col gap-3">
      <div className="text-t9 font-bold uppercase tracking-wide text-muted">
        {isViewAs ? 'Viewing as' : 'Connected with'}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <img src={meta.icon} alt="" className="h-8 w-8" />
          <div className="min-w-0">
            <div className="text-t11 font-bold">
              <Address
                address={state.displayAddress ?? state.address}
                copyable
                copyValue={state.address}
              />
            </div>
            <div className="text-t10 text-muted">{meta.label}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isViewAs ? (
            <button
              type="button"
              className="t-btn"
              onClick={account.clearViewAs}
            >
              EXIT VIEW
            </button>
          ) : (
            <button
              type="button"
              className="t-btn"
              onClick={() => void signOut({ id: state.chainType! })}
            >
              OUT
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
