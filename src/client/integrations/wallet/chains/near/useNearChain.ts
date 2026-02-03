import { useCallback, useMemo } from 'react'

import type { ConnectorAction } from '@hot-labs/near-connect'
import type { WalletState, WalletTransferParams } from '../../context'
import { useNearWallet } from '@/client/integrations/near/wallet'

type NearChainValue = {
  state: WalletState | null
  connect: () => void
  disconnect: () => Promise<void>
  signMessage: (args: {
    message: string
    recipient: string
    nonce: Uint8Array
    callbackUrl?: string
  }) => Promise<{ signature: string; publicKey: string }>
  sendNep141Transfer: (
    params: WalletTransferParams,
  ) => Promise<{ hash: string } | null>
}

const TGas = 1_000_000_000_000n

function functionCallAction(
  methodName: string,
  args: object,
  gas: bigint,
  deposit: bigint,
): ConnectorAction {
  return {
    type: 'FunctionCall',
    params: {
      methodName,
      args,
      gas: gas.toString(),
      deposit: deposit.toString(),
    },
  }
}

export function useNearChain(): NearChainValue {
  const nearWallet = useNearWallet()

  const state = useMemo<WalletState | null>(() => {
    if (!nearWallet.accountId) return null
    return {
      address: nearWallet.accountId,
      displayAddress: nearWallet.accountId,
      network: 'near:mainnet',
      chainType: 'near',
    }
  }, [nearWallet.accountId])

  const connect = useCallback(() => {
    nearWallet.connect()
  }, [nearWallet])

  const disconnect = useCallback(async () => {
    await nearWallet.signOut()
  }, [nearWallet])

  const signMessage = useCallback(
    async (args: {
      message: string
      recipient: string
      nonce: Uint8Array
      callbackUrl?: string
    }) => {
      if (!nearWallet.accountId) {
        throw new Error('Connect a NEAR wallet to sign this message.')
      }

      const res = await nearWallet.signMessage(args)
      return { signature: res.signature, publicKey: res.publicKey }
    },
    [nearWallet],
  )

  const sendNep141Transfer = useCallback(
    async (params: WalletTransferParams) => {
      const { assetId, to, amount, memo } = params

      const nearNep141 = assetId.match(/^1cs_v1:near:nep141:(?<contract>.+)$/)
        ?.groups as { contract?: string } | undefined
      if (!nearNep141?.contract) return null

      if (!nearWallet.accountId) {
        throw new Error('Connect a NEAR wallet to send this deposit.')
      }

      const outcome = await nearWallet.signAndSendTransaction({
        receiverId: nearNep141.contract,
        actions: [
          functionCallAction(
            'ft_transfer',
            {
              receiver_id: to,
              amount,
              ...(memo ? { memo } : {}),
            },
            30n * TGas,
            1n,
          ),
        ],
      })

      const hash =
        (outcome as any)?.transaction?.hash ??
        (outcome as any)?.transaction_outcome?.id
      return { hash: typeof hash === 'string' ? hash : '' }
    },
    [nearWallet],
  )

  return { state, connect, disconnect, signMessage, sendNep141Transfer }
}
