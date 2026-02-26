import { Link } from '@tanstack/react-router'

import logoUrl from '@assets/boringlogo-m.svg?url'

import ConnectWallet from './ConnectWallet'
import VerifyBackendDialog from './VerifyBackendDialog'
import { useAccount } from '@/client/integrations/wallet'
import { Address } from '@/client/ui/components/Address'

export default function Header() {
  const account = useAccount()

  return (
    <header className="rounded-sm border border-[#c6d6e8] bg-[#edf5fa] px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Link
          to="/buckets"
          aria-label="Home"
          className="order-1 shrink-0 rounded-sm opacity-90 transition-opacity hover:opacity-100"
        >
          <img src={logoUrl} alt="" className="h-10 w-auto" />
        </Link>

        <div className="order-2 ml-auto flex items-center gap-3 text-t10 sm:order-3">
          <ConnectWallet />
        </div>

        <nav className="order-3 flex w-full flex-wrap items-center gap-x-5 gap-y-2 text-t11 sm:order-2 sm:w-auto">
          <Link
            to="/buckets"
            aria-label="Buckets"
            className="t-link-nav"
            activeProps={{ className: 't-link-nav font-semibold' }}
          >
            CREATE
          </Link>
          <Link
            to="/feed"
            aria-label="Feed"
            className="t-link-nav"
            activeProps={{ className: 't-link-nav font-semibold' }}
          >
            FEED
          </Link>
          <Link
            to="/leaderboard"
            aria-label="Leaderboard"
            className="t-link-nav"
            activeProps={{ className: 't-link-nav font-semibold' }}
          >
            LEADERBOARD
          </Link>
          <Link
            to="/portfolio"
            aria-label="Portfolio"
            className="t-link-nav"
            activeProps={{ className: 't-link-nav font-semibold' }}
          >
            PORTFOLIO
          </Link>
        </nav>
      </div>
      {account.viewAs ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-sm border border-[#c6d6e8] bg-paper p-2 text-t10">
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
            [CLOSE VIEW]
          </button>
        </div>
      ) : null}
      {account.invalidViewAsMessage ? (
        <div className="mt-3 rounded-sm border border-[#d43f3a] bg-[#fff7f7] p-2 text-t10 text-red-700">
          Ignored invalid <span className="font-bold">`viewAs`</span> query
          parameter: {account.invalidViewAsMessage}
        </div>
      ) : null}
      <VerifyBackendDialog />
    </header>
  )
}
