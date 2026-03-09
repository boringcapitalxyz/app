import {
  messageFactory,
  prepareBroadcastRequest,
  solverRelay,
} from '@defuse-protocol/internal-utils'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import { createAppError } from '@/server/lib/errors/appError'
import { getServerEnv } from '@/server/env'
import { SignedMessageArraySchema } from '@/server/trpc/schemas/signedMessages'

const DEFAULT_SOLVER_RELAY_BASE_URL =
  'https://solver-relay-v2.chaindefuser.com/'

function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`
}

async function publishIntentsToSolverRelay(args: {
  signedDatas: Array<unknown>
  quoteHashes?: Array<string>
}): Promise<{ intentHashes: Array<string> }> {
  const env = getServerEnv()
  const baseURL = normalizeBaseUrl(
    env.SOLVER_RELAY_BASE_URL ?? DEFAULT_SOLVER_RELAY_BASE_URL,
  )

  const result = await solverRelay.publishIntents(
    {
      quote_hashes: args.quoteHashes ?? [],
      signed_datas: args.signedDatas as any,
    },
    {
      baseURL,
      solverRelayApiKey: env.SOLVER_RELAY_API_KEY ?? undefined,
    },
  )

  if (result.isErr()) {
    const err = result.unwrapErr() as any
    const code = typeof err?.code === 'string' ? err.code : 'UNKNOWN_ERROR'
    const message = err?.message ? String(err.message) : 'Publish failed'

    if (code === 'NETWORK_ERROR') {
      throw createAppError({
        domain: 'ORDER',
        reason: 'PUBLISH_AMBIGUOUS',
        cause: err,
        internalDebug: {
          input: {
            code,
            message,
          },
        },
      })
    }

    if (code === 'NONCE_USED') {
      throw createAppError({
        domain: 'ORDER',
        reason: 'NONCE_ALREADY_USED',
        cause: err,
        internalDebug: {
          input: {
            code,
            message,
          },
        },
      })
    }

    if (
      code === 'SIGNATURE_INVALID' ||
      code === 'SIGNATURE_EXPIRED' ||
      code === 'PUBLIC_KEY_NOT_EXIST' ||
      code === 'INVALID_SALT'
    ) {
      throw createAppError({
        domain: 'ORDER',
        reason: 'SIGNATURE_INVALID',
        cause: err,
        internalDebug: {
          input: {
            code,
            message,
          },
        },
      })
    }

    if (code === 'INSUFFICIENT_BALANCE') {
      throw createAppError({
        domain: 'ORDER',
        reason: 'BALANCE_INSUFFICIENT',
        cause: err,
        internalDebug: {
          input: {
            code,
            message,
          },
        },
      })
    }

    throw createAppError({
      domain: 'SYSTEM',
      reason: 'UNEXPECTED',
      cause: err,
      internalDebug: {
        input: {
          code,
          message,
        },
      },
    })
  }

  return { intentHashes: result.unwrap() }
}

export const intentsRouter = {
  publishSignedIntents: publicProcedure
    .input(
      z.object({
        user: z.object({
          userAddress: z.string().min(1),
          userChainType: z.enum(['evm', 'solana', 'near', 'webauthn']),
        }),
        signedMessages: SignedMessageArraySchema,
        quoteHashes: z.array(z.string().min(1)).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const signedDatas = input.signedMessages.map((m) => {
        if (m.messageType === 'NEP413') {
          const nonceBytes = Buffer.from(m.nonce, 'base64')
          return prepareBroadcastRequest.prepareSwapSignedData(
            {
              type: 'NEP413',
              signatureData: {
                accountId: input.user.userAddress,
                publicKey: m.publicKey,
                signature: m.signature,
              },
              signedData: {
                message: m.message,
                recipient: m.recipient,
                nonce: new Uint8Array(nonceBytes),
              },
            },
            {
              userAddress: input.user.userAddress,
              userChainType: input.user.userChainType,
            },
          )
        }

        if (m.messageType === 'ERC191') {
          return prepareBroadcastRequest.prepareSwapSignedData(
            {
              type: 'ERC191',
              signatureData: m.signature,
              signedData: { message: m.message },
            },
            {
              userAddress: input.user.userAddress,
              userChainType: input.user.userChainType,
            },
          )
        }

        if (m.messageType === 'WEBAUTHN') {
          const payloadBytes = new TextEncoder().encode(m.payload)
          const signatureData = {
            signature: Buffer.from(m.signature.signature, 'base64'),
            clientDataJSON: Buffer.from(m.signature.clientDataJSON, 'base64'),
            authenticatorData: Buffer.from(
              m.signature.authenticatorData,
              'base64',
            ),
          }

          return prepareBroadcastRequest.prepareSwapSignedData(
            {
              type: 'WEBAUTHN',
              signatureData: signatureData as any,
              signedData: {
                challenge: messageFactory.makeChallenge(payloadBytes),
                payload: m.payload,
                parsedPayload: JSON.parse(m.payload),
              },
            },
            {
              userAddress: input.user.userAddress,
              userChainType: input.user.userChainType,
            },
          )
        }

        const messageBytes = Buffer.from(m.message, 'base64')
        const signatureBytes = Buffer.from(m.signature, 'base64')

        return prepareBroadcastRequest.prepareSwapSignedData(
          {
            type: 'SOLANA',
            signatureData: new Uint8Array(signatureBytes),
            signedData: { message: new Uint8Array(messageBytes) },
          },
          {
            userAddress: input.user.userAddress,
            userChainType: input.user.userChainType,
          },
        )
      })

      return await publishIntentsToSolverRelay({
        signedDatas,
        quoteHashes: input.quoteHashes,
      })
    }),

  publishIntents: publicProcedure
    .input(
      z.object({
        signedDatas: z.array(z.unknown()).min(1),
        quoteHashes: z.array(z.string().min(1)).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      return await publishIntentsToSolverRelay({
        signedDatas: input.signedDatas,
        quoteHashes: input.quoteHashes,
      })
    }),
} satisfies TRPCRouterRecord
