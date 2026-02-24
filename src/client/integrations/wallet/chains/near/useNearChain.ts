import { useCallback, useMemo } from 'react'

import { TGas, functionCallAction } from './actions'
import type { WalletState, WalletTransferParams } from '../../context'
import { useNearWallet } from '@/client/integrations/near/wallet'

const NEAR_MAINNET_RPC_URL = 'https://rpc.mainnet.near.org'
const DEFAULT_STORAGE_DEPOSIT_YOCTO = 1_250_000_000_000_000_000_000n

type NearRpcCallFunctionResult = {
  result?: Array<number>
}

type NearRpcResponse = {
  result?: NearRpcCallFunctionResult
  error?: {
    message?: string
    data?: unknown
  }
}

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

function encodeArgsBase64(args: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(args))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decodeJsonFromBytes(bytes: Array<number>): unknown {
  const text = new TextDecoder().decode(Uint8Array.from(bytes)).trim()
  if (!text) return null
  return JSON.parse(text)
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

async function nearRpcCallFunction(args: {
  contractId: string
  methodName: string
  params: object
}): Promise<unknown> {
  const res = await fetch(NEAR_MAINNET_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'bucket-near-wallet',
      method: 'query',
      params: {
        request_type: 'call_function',
        finality: 'final',
        account_id: args.contractId,
        method_name: args.methodName,
        args_base64: encodeArgsBase64(args.params),
      },
    }),
  })

  if (!res.ok) {
    throw new Error(`NEAR RPC HTTP ${res.status}`)
  }

  const body = (await res.json()) as NearRpcResponse
  if (body.error) {
    throw new Error(
      body.error.message
        ? `NEAR RPC error: ${body.error.message}`
        : 'NEAR RPC error',
    )
  }

  if (!body.result || !Array.isArray(body.result.result)) {
    throw new Error('Malformed NEAR call_function response')
  }

  return decodeJsonFromBytes(body.result.result)
}

async function getStorageRegistrationState(args: {
  contractId: string
  accountId: string
}): Promise<boolean | null> {
  try {
    const decoded = await nearRpcCallFunction({
      contractId: args.contractId,
      methodName: 'storage_balance_of',
      params: { account_id: args.accountId },
    })
    return decoded !== null
  } catch {
    return null
  }
}

async function getStorageDepositMinYocto(contractId: string): Promise<bigint> {
  try {
    const decoded = await nearRpcCallFunction({
      contractId,
      methodName: 'storage_balance_bounds',
      params: {},
    })
    if (!decoded || typeof decoded !== 'object') {
      return DEFAULT_STORAGE_DEPOSIT_YOCTO
    }

    const minRaw = (decoded as { min?: unknown }).min
    if (typeof minRaw === 'string' && /^\d+$/.test(minRaw)) {
      return BigInt(minRaw)
    }

    if (typeof minRaw === 'number' && Number.isFinite(minRaw) && minRaw > 0) {
      return BigInt(Math.trunc(minRaw))
    }
  } catch {
    // Fallback to a safe default NEP-145 storage estimate when view calls fail.
  }

  return DEFAULT_STORAGE_DEPOSIT_YOCTO
}

function isReceiverNotRegisteredError(
  error: unknown,
  receiverId: string,
): boolean {
  const message = getErrorMessage(error)
  if (!/not registered/i.test(message)) return false
  const receiver = receiverId.trim().toLowerCase()
  if (!receiver) return true
  return message.toLowerCase().includes(receiver)
}

function isInsufficientStorageDepositError(error: unknown): boolean {
  const message = getErrorMessage(error)
  return /insufficient|not enough|doesn't have enough|attached deposit/i.test(
    message,
  )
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
      const contractId = nearNep141.contract

      if (!nearWallet.accountId) {
        throw new Error('Connect a NEAR wallet to send this deposit.')
      }

      const transferActions = [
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
      ]

      const submitTransfer = () =>
        nearWallet.signAndSendTransaction({
          receiverId: contractId,
          actions: transferActions,
        })

      const registerReceiverStorage = async () => {
        try {
          const minStorageDepositYocto =
            await getStorageDepositMinYocto(contractId)
          await nearWallet.signAndSendTransaction({
            receiverId: contractId,
            actions: [
              functionCallAction(
                'storage_deposit',
                {
                  account_id: to,
                  registration_only: true,
                },
                30n * TGas,
                minStorageDepositYocto,
              ),
            ],
          })
        } catch (error) {
          if (isInsufficientStorageDepositError(error)) {
            throw new Error(
              'Not enough NEAR to register the deposit address for this token. Add a small NEAR balance and retry.',
            )
          }
          throw error
        }
      }

      let attemptedRegistration = false
      const registrationState = await getStorageRegistrationState({
        contractId,
        accountId: to,
      })
      if (registrationState === false) {
        await registerReceiverStorage()
        attemptedRegistration = true
      }

      let outcome: Awaited<ReturnType<typeof submitTransfer>>
      try {
        outcome = await submitTransfer()
      } catch (error) {
        if (!isReceiverNotRegisteredError(error, to)) throw error
        if (!attemptedRegistration) {
          await registerReceiverStorage()
          attemptedRegistration = true
        }
        outcome = await submitTransfer()
      }

      const hash =
        (outcome as any)?.transaction?.hash ??
        (outcome as any)?.transaction_outcome?.id
      return { hash: typeof hash === 'string' ? hash : '' }
    },
    [nearWallet],
  )

  return { state, connect, disconnect, signMessage, sendNep141Transfer }
}
