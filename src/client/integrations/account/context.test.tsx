import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AccountProvider, useAccount } from './context'
import type { AccountContextValue } from './context'
import type { WalletContextValue } from '@/client/integrations/wallet/context'
import { WalletContext } from '@/client/integrations/wallet/context'

type Snapshot = Pick<AccountContextValue, 'mode' | 'canMutate'> & {
  viewAsRaw: string | null
}

function buildConnectedWallet(): WalletContextValue {
  return {
    isReady: true,
    state: {
      chainType: 'near',
      address: 'wallet-owner.near',
      displayAddress: 'wallet-owner.near',
    },
    statesByChain: {
      near: {
        chainType: 'near',
        address: 'wallet-owner.near',
        displayAddress: 'wallet-owner.near',
      },
    },
    connectors: [],
    isLoading: false,
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    sendTransfer: vi.fn(() => Promise.resolve({ hash: '0xhash' })),
    signMessage: vi.fn(() =>
      Promise.resolve({
        chainType: 'evm' as const,
        signature: '0xsigned',
      }),
    ),
  }
}

function SnapshotProbe({ snapshots }: { snapshots: Array<Snapshot> }) {
  const account = useAccount()
  snapshots.push({
    mode: account.mode,
    canMutate: account.canMutate,
    viewAsRaw: account.viewAs?.raw ?? null,
  })
  return <div data-testid="account-mode">{account.mode}</div>
}

describe('AccountProvider', () => {
  beforeEach(() => {
    window.history.replaceState(window.history.state, '', '/')
  })

  afterEach(() => {
    window.history.replaceState(window.history.state, '', '/')
  })

  it('applies viewAs mode before child mount effects run', () => {
    window.history.replaceState(
      window.history.state,
      '',
      '/?viewAs=near:viewer.near',
    )

    const snapshots: Array<Snapshot> = []

    render(
      <WalletContext.Provider value={buildConnectedWallet()}>
        <AccountProvider>
          <SnapshotProbe snapshots={snapshots} />
        </AccountProvider>
      </WalletContext.Provider>,
    )

    expect(snapshots[0]).toEqual({
      mode: 'viewAs',
      canMutate: false,
      viewAsRaw: 'near:viewer.near',
    })
    expect(screen.getByTestId('account-mode').textContent).toBe('viewAs')
  })
})
