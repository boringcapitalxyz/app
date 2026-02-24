import { publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  cancelPreparedOrder,
  closeOpenInvestment,
  finalizePreparedOrder,
  pollOrderStatus,
  prepareExitOrder,
  prepareInvestOrder,
  previewExitOrder,
  preview as previewUnified,
  submitOrderDepositTx,
} from '@/server/services/orderLifecycle'
import {
  OrderCancelPreparedInputSchema,
  OrderCloseOpenInvestmentInputSchema,
  OrderConfirmInputSchema,
  OrderExitInvestmentInputSchema,
  OrderFinalizePreparedInputSchema,
  OrderPollStatusInputSchema,
  OrderPrepareExitInputSchema,
  OrderPrepareInvestInputSchema,
  OrderPreviewExitInputSchema,
  OrderPreviewInputSchema,
  OrderSubmitDepositTxInputSchema,
} from '@/server/trpc/schemas/orders'

export const ordersRouter = {
  preview: publicProcedure
    .input(OrderPreviewInputSchema)
    .mutation(async ({ input }) => {
      return await previewUnified(input)
    }),

  prepareInvest: publicProcedure
    .input(OrderPrepareInvestInputSchema)
    .mutation(async ({ input }) => {
      return await prepareInvestOrder(input)
    }),

  // Deprecated: retained temporarily for backward compatibility.
  confirm: publicProcedure
    .input(OrderConfirmInputSchema)
    .mutation(async ({ input }) => {
      return await prepareInvestOrder(input)
    }),

  prepareExit: publicProcedure
    .input(OrderPrepareExitInputSchema)
    .mutation(async ({ input }) => {
      return await prepareExitOrder(input)
    }),

  previewExit: publicProcedure
    .input(OrderPreviewExitInputSchema)
    .mutation(async ({ input }) => {
      return await previewExitOrder(input)
    }),

  // Deprecated: retained temporarily for backward compatibility.
  exitInvestment: publicProcedure
    .input(OrderExitInvestmentInputSchema)
    .mutation(async ({ input }) => {
      return await prepareExitOrder(input)
    }),

  finalizePreparedOrder: publicProcedure
    .input(OrderFinalizePreparedInputSchema)
    .mutation(async ({ input }) => {
      return { order: await finalizePreparedOrder(input) }
    }),

  cancelPreparedOrder: publicProcedure
    .input(OrderCancelPreparedInputSchema)
    .mutation(async ({ input }) => {
      return await cancelPreparedOrder(input)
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
