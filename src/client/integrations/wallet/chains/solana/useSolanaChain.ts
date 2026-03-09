import { useCallback, useMemo } from 'react'

import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { useWalletModal } from '@solana/wallet-adapter-react-ui'
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddress,
} from '@solana/spl-token'
import { PublicKey, Transaction } from '@solana/web3.js'

import type { WalletState, WalletTransferParams } from '../../context'
import {
  createWalletAppError,
  toWalletError,
} from '@/client/integrations/wallet/appError'

type SolanaChainValue = {
  state: WalletState | null
  connect: () => void
  disconnect: () => Promise<void>
  signMessage: (message: Uint8Array) => Promise<Uint8Array | null>
  sendSplTransfer: (
    params: WalletTransferParams,
  ) => Promise<{ hash: string } | null>
}

export function useSolanaChain(): SolanaChainValue {
  const { setVisible } = useWalletModal()
  const wallet = useWallet()
  const { connection } = useConnection()

  const connect = useCallback(() => {
    setVisible(true)
  }, [setVisible])

  const disconnect = useCallback(async () => {
    await wallet.disconnect()
  }, [wallet])

  const state = useMemo<WalletState | null>(() => {
    if (!wallet.publicKey) return null
    const address = wallet.publicKey.toBase58()
    return {
      address,
      displayAddress: address,
      network: 'sol:mainnet',
      chainType: 'solana',
    }
  }, [wallet.publicKey])

  const sendSplTransfer = useCallback(
    async (params: WalletTransferParams) => {
      const { assetId, to, amount } = params

      const solSpl = assetId.match(
        /^1cs_v1:sol:spl:(?<mint>[1-9A-HJ-NP-Za-km-z]+)$/,
      )?.groups as { mint?: string } | undefined
      if (!solSpl?.mint) return null

      if (!wallet.publicKey) {
        throw toWalletError(
          createWalletAppError({
            reason: 'NOT_CONNECTED',
            userMessage: 'Connect a Solana wallet to send this deposit.',
          }),
        )
      }

      let mint: PublicKey
      let destination: PublicKey
      try {
        mint = new PublicKey(solSpl.mint)
      } catch {
        throw toWalletError(
          createWalletAppError({
            reason: 'ASSET_ID_INVALID',
            userMessage: `Invalid Solana mint address: ${solSpl.mint}`,
          }),
        )
      }

      try {
        destination = new PublicKey(to)
      } catch {
        throw toWalletError(
          createWalletAppError({
            reason: 'ADDRESS_INVALID',
            userMessage: `Invalid Solana deposit address: ${to}`,
          }),
        )
      }

      const fromAta = await getAssociatedTokenAddress(mint, wallet.publicKey)

      const destinationInfo = await connection.getAccountInfo(destination)
      const isTokenAccount =
        destinationInfo && destinationInfo.owner.equals(TOKEN_PROGRAM_ID)

      const destinationTokenAccount = isTokenAccount
        ? destination
        : await getAssociatedTokenAddress(mint, destination, true)

      const tx = new Transaction()

      if (!isTokenAccount) {
        const ataInfo = await connection.getAccountInfo(destinationTokenAccount)
        if (!ataInfo) {
          tx.add(
            createAssociatedTokenAccountInstruction(
              wallet.publicKey,
              destinationTokenAccount,
              destination,
              mint,
            ),
          )
        }
      }

      tx.add(
        createTransferInstruction(
          fromAta,
          destinationTokenAccount,
          wallet.publicKey,
          BigInt(amount),
        ),
      )

      const hash = await wallet.sendTransaction(tx, connection)
      return { hash }
    },
    [connection, wallet],
  )

  const signMessage = useCallback(
    async (message: Uint8Array) => {
      if (!wallet.publicKey) return null
      if (!wallet.signMessage) {
        throw toWalletError(
          createWalletAppError({
            reason: 'SIGN_FAILED',
            userMessage:
              'Connected Solana wallet does not support signMessage.',
          }),
        )
      }
      return await wallet.signMessage(message)
    },
    [wallet],
  )

  return { state, connect, disconnect, signMessage, sendSplTransfer }
}
