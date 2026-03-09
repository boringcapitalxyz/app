import { useCallback, useMemo } from 'react'

import {
  useAccount,
  useConnect,
  useConnections,
  useDisconnect,
  useSignMessage,
  useSwitchChain,
  useWriteContract,
} from 'wagmi'
import { erc20Abi, isAddress as isEvmAddress } from 'viem'

import { EVM_CHAIN_ID_BY_SLUG } from './wagmiConfig'

import type { Connector } from 'wagmi'
import type { WalletState, WalletTransferParams } from '../../context'
import {
  createWalletAppError,
  toWalletError,
} from '@/client/integrations/wallet/appError'

type EvmChainValue = {
  state: WalletState | null
  connectors: Array<Connector>
  connect: (connector: Connector) => Promise<void>
  disconnectAll: () => Promise<void>
  signMessage: (message: string) => Promise<string | null>
  sendErc20Transfer: (
    params: WalletTransferParams,
  ) => Promise<{ hash: string } | null>
}

export function useEvmChain(): EvmChainValue {
  const { connectAsync, connectors } = useConnect()
  const { disconnectAsync } = useDisconnect()
  const account = useAccount()
  const connections = useConnections()

  const connect = useCallback(
    async (connector: Connector) => {
      await connectAsync({ connector })
    },
    [connectAsync],
  )

  const disconnectAll = useCallback(async () => {
    const disconnects = connections.map(({ connector }) => {
      return disconnectAsync({ connector })
    })
    await Promise.all(disconnects)
  }, [connections, disconnectAsync])

  const state = useMemo<WalletState | null>(() => {
    if (!account.address || !account.chainId) return null
    return {
      address: account.address,
      displayAddress: account.address,
      network: account.chainId ? `eth:${account.chainId}` : 'eth',
      chainType: 'evm',
    }
  }, [account.address, account.chainId])

  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const { signMessageAsync } = useSignMessage()

  const signMessage = useCallback(
    async (message: string) => {
      if (!account.address) return null
      return await signMessageAsync({ message })
    },
    [account.address, signMessageAsync],
  )

  const sendErc20Transfer = useCallback(
    async (params: WalletTransferParams) => {
      const { assetId, to, amount } = params

      const evmErc20 = assetId.match(
        /^1cs_v1:(?<chain>[a-z0-9]+):erc20:(?<contract>0x[a-fA-F0-9]{40})$/,
      )?.groups as { chain?: string; contract?: string } | undefined
      if (!evmErc20?.chain || !evmErc20.contract) return null

      if (!account.address) {
        throw toWalletError(
          createWalletAppError({
            reason: 'NOT_CONNECTED',
            userMessage: 'Connect an EVM wallet to send this deposit.',
          }),
        )
      }

      if (!isEvmAddress(to)) {
        throw toWalletError(
          createWalletAppError({
            reason: 'ADDRESS_INVALID',
            userMessage: `Invalid EVM deposit address: ${to}`,
          }),
        )
      }

      const contract = evmErc20.contract
      if (!isEvmAddress(contract)) {
        throw toWalletError(
          createWalletAppError({
            reason: 'ASSET_ID_INVALID',
            userMessage: `Invalid ERC20 contract address: ${contract}`,
          }),
        )
      }

      const targetChainId = EVM_CHAIN_ID_BY_SLUG[evmErc20.chain]
      if (!targetChainId) {
        throw toWalletError(
          createWalletAppError({
            reason: 'CHAIN_UNSUPPORTED',
            userMessage: `Unsupported EVM chain: ${evmErc20.chain}`,
          }),
        )
      }

      if (account.chainId !== targetChainId) {
        await switchChainAsync({ chainId: targetChainId })
      }

      const hash = await writeContractAsync({
        chainId: targetChainId,
        address: contract,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [to, BigInt(amount)],
      })

      return { hash }
    },
    [account.address, account.chainId, switchChainAsync, writeContractAsync],
  )

  return {
    state,
    connectors: connectors as Array<Connector>,
    connect,
    disconnectAll,
    signMessage,
    sendErc20Transfer,
  }
}
