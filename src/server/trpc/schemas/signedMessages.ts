import { z } from 'zod'

export const SignedMessageSchema = z.discriminatedUnion('messageType', [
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
])

export const SignedMessageArraySchema = z.array(SignedMessageSchema).min(1)
