import {
  messageFactory,
  prepareBroadcastRequest,
  solverRelay,
} from '@defuse-protocol/internal-utils'
import { TRPCError } from '@trpc/server'
import { z } from 'zod'

import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import { getServerEnv } from '@/server/env'

const DEFAULT_SOLVER_RELAY_BASE_URL =
  'https://solver-relay-v2.chaindefuser.com/'

function normalizeBaseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`
}

export const intentsRouter = {
  publishSignedIntents: publicProcedure
    .input(
      z.object({
        user: z.object({
          userAddress: z.string().min(1),
          userChainType: z.enum(['evm', 'solana', 'near', 'webauthn']),
        }),
        signedMessages: z
          .array(
            z.discriminatedUnion('messageType', [
              z.object({
                messageType: z.literal('ERC191'),
                message: z.string().min(1),
                signature: z.string().min(1),
              }),
              z.object({
                messageType: z.literal('WEBAUTHN'),
                payload: z.string().min(1),
                signature: z.object({
                  signature: z.string().min(1),
                  clientDataJSON: z.string().min(1),
                  authenticatorData: z.string().min(1),
                }),
              }),
              z.object({
                messageType: z.literal('SOLANA'),
                message: z.string().min(1),
                signature: z.string().min(1),
              }),
              z.object({
                messageType: z.literal('NEP413'),
                message: z.string().min(1),
                recipient: z.string().min(1),
                nonce: z.string().min(1),
                publicKey: z.string().min(1),
                signature: z.string().min(1),
              }),
            ]),
          )
          .min(1),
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

      const env = getServerEnv()
      const baseURL = normalizeBaseUrl(
        env.SOLVER_RELAY_BASE_URL ?? DEFAULT_SOLVER_RELAY_BASE_URL,
      )

      const result = await solverRelay.publishIntents(
        {
          quote_hashes: input.quoteHashes ?? [],
          signed_datas: signedDatas as any,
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

        throw new TRPCError({
          code:
            code === 'NETWORK_ERROR'
              ? 'SERVICE_UNAVAILABLE'
              : code === 'SIGNATURE_INVALID' ||
                  code === 'SIGNATURE_EXPIRED' ||
                  code === 'NONCE_USED' ||
                  code === 'PUBLIC_KEY_NOT_EXIST' ||
                  code === 'INSUFFICIENT_BALANCE' ||
                  code === 'INVALID_SALT'
                ? 'BAD_REQUEST'
                : 'INTERNAL_SERVER_ERROR',
          message: `${code}: ${message}`,
        })
      }

      return { intentHashes: result.unwrap() }
    }),

  publishIntents: publicProcedure
    .input(
      z.object({
        signedDatas: z.array(z.unknown()).min(1),
        quoteHashes: z.array(z.string().min(1)).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const env = getServerEnv()
      const baseURL = normalizeBaseUrl(
        env.SOLVER_RELAY_BASE_URL ?? DEFAULT_SOLVER_RELAY_BASE_URL,
      )

      const result = await solverRelay.publishIntents(
        {
          quote_hashes: input.quoteHashes ?? [],
          signed_datas: input.signedDatas as any,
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

        throw new TRPCError({
          code:
            code === 'NETWORK_ERROR'
              ? 'SERVICE_UNAVAILABLE'
              : code === 'SIGNATURE_INVALID' ||
                  code === 'SIGNATURE_EXPIRED' ||
                  code === 'NONCE_USED' ||
                  code === 'PUBLIC_KEY_NOT_EXIST' ||
                  code === 'INSUFFICIENT_BALANCE' ||
                  code === 'INVALID_SALT'
                ? 'BAD_REQUEST'
                : 'INTERNAL_SERVER_ERROR',
          message: `${code}: ${message}`,
        })
      }

      return { intentHashes: result.unwrap() }
    }),
} satisfies TRPCRouterRecord
