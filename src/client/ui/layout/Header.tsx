import { Link } from '@tanstack/react-router'

import logoUrl from '@assets/boringlogo-m.svg?url'

import ConnectWallet from './ConnectWallet'
import VerifyBackendDialog from './VerifyBackendDialog'
import { useAccount } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'

export default function Header() {
  const account = useAccount()

  return (
    <header className="border-b border-ink pb-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link
          to="/buckets"
          aria-label="Home"
          className="order-1 shrink-0 rounded-sm opacity-80 hover:opacity-100"
        >
          <img src={logoUrl} alt="" className="h-10 w-auto" />
        </Link>

        <div className="order-2 ml-auto flex items-center gap-3 text-t10 sm:order-3">
          <ConnectWallet />
        </div>

        <nav className="order-3 flex w-full flex-wrap items-center gap-x-5 gap-y-2 text-t12 sm:order-2 sm:w-auto">
          <Link
            to="/buckets"
            aria-label="Buckets"
            className="opacity-70 hover:opacity-100"
            activeProps={{ className: 't-link font-bold opacity-100' }}
          >
            [CREATE]
          </Link>
          <Link
            to="/feed"
            aria-label="Feed"
            className="opacity-70 hover:opacity-100"
            activeProps={{ className: 't-link font-bold opacity-100' }}
          >
            [FEED]
          </Link>
          <Link
            to="/leaderboard"
            aria-label="Leaderboard"
            className="opacity-70 hover:opacity-100"
            activeProps={{ className: 't-link font-bold opacity-100' }}
          >
            [LEADERBOARD]
          </Link>
          <Link
            to="/portfolio"
            aria-label="Portfolio"
            className="opacity-70 hover:opacity-100"
            activeProps={{ className: 't-link font-bold opacity-100' }}
          >
            [PORTFOLIO]
          </Link>
        </nav>
      </div>
      {account.viewAs ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 border border-ink p-1 text-t9">
          <span className="text-muted">
            VIEWING AS{' '}
            <span className="break-all text-ink">
              {account.viewAs.chainType}:
              <Address address={account.viewAs.address} className="text-ink" />
            </span>
          </span>
          <button
            type="button"
            className="t-btn px-1 py-0"
            onClick={account.clearViewAs}
          >
            [EXIT VIEW]
          </button>
        </div>
      ) : null}
      {account.invalidViewAsMessage ? (
        <div className="mt-2 border border-ink p-1 text-t9 text-red-700">
          Ignored invalid <span className="font-bold">`viewAs`</span> query
          parameter: {account.invalidViewAsMessage}
        </div>
      ) : null}
      <VerifyBackendDialog />
    </header>
  )
}
