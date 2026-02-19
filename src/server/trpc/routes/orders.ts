import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  closeOpenInvestment,
  confirmOrder,
  exitInvestmentOrder,
  pollOrderStatus,
  previewOrder,
  submitOrderDepositTx,
} from '@/server/services/orderLifecycle'
import {
  OrderCloseOpenInvestmentInputSchema,
  OrderConfirmInputSchema,
  OrderExitInvestmentInputSchema,
  OrderPollStatusInputSchema,
  OrderPreviewInputSchema,
  OrderSubmitDepositTxInputSchema,
} from '@/server/trpc/schemas/orders'

export const ordersRouter = {
  preview: publicProcedure
    .input(OrderPreviewInputSchema)
    .mutation(async ({ input }) => {
      return await previewOrder(input)
    }),

  confirm: publicProcedure
    .input(OrderConfirmInputSchema)
    .mutation(async ({ input }) => {
      return await confirmOrder(input)
    }),

  exitInvestment: publicProcedure
    .input(OrderExitInvestmentInputSchema)
    .mutation(async ({ input }) => {
      return await exitInvestmentOrder(input)
    }),

  closeOpenInvestment: publicProcedure
    .input(OrderCloseOpenInvestmentInputSchema)
    .mutation(async ({ input }) => {
      return await closeOpenInvestment(input)
    }),

  submitDepositTx: publicProcedure
    .input(OrderSubmitDepositTxInputSchema)
    .mutation(async ({ input }) => {
      return await submitOrderDepositTx(input)
    }),

  pollStatus: publicProcedure
    .input(OrderPollStatusInputSchema)
    .query(async ({ input }) => {
      return await pollOrderStatus(input)
    }),
} satisfies TRPCRouterRecord
