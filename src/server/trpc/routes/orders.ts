import { protectedProcedure, publicProcedure } from '../init'

import type { TRPCRouterRecord } from '@trpc/server'

import {
  cancelPreparedOrder,
  closeOpenInvestment,
  finalizePreparedOrder,
  getPersistedOrderSnapshot,
  prepareExitOrder,
  prepareInvestOrder,
  prepareRebalanceOrder,
  previewExitOrder,
  previewRebalanceOrder,
  preview as previewUnified,
  submitOrderDepositTx,
} from '@/server/services/orderLifecycle'
import {
  OrderCancelPreparedInputSchema,
  OrderCloseOpenInvestmentInputSchema,
  OrderConfirmInputSchema,
  OrderExitInvestmentInputSchema,
  OrderFinalizePreparedInputSchema,
  OrderGetPersistedSnapshotInputSchema,
  OrderPrepareExitInputSchema,
  OrderPrepareInvestInputSchema,
  OrderPrepareRebalanceInputSchema,
  OrderPreviewExitInputSchema,
  OrderPreviewInputSchema,
  OrderPreviewRebalanceInputSchema,
  OrderSubmitDepositTxInputSchema,
} from '@/server/trpc/schemas/orders'

export const ordersRouter = {
  preview: publicProcedure
    .input(OrderPreviewInputSchema)
    .mutation(async ({ input }) => {
      return await previewUnified(input)
    }),

  prepareInvest: protectedProcedure
    .input(OrderPrepareInvestInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await prepareInvestOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
        userChainType: ctx.session.chainType,
      })
    }),

  // Deprecated: retained temporarily for backward compatibility.
  confirm: protectedProcedure
    .input(OrderConfirmInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await prepareInvestOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
        userChainType: ctx.session.chainType,
      })
    }),

  prepareExit: protectedProcedure
    .input(OrderPrepareExitInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await prepareExitOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
        userChainType: ctx.session.chainType,
      })
    }),

  previewExit: publicProcedure
    .input(OrderPreviewExitInputSchema)
    .mutation(async ({ input }) => {
      return await previewExitOrder(input)
    }),

  previewRebalance: protectedProcedure
    .input(OrderPreviewRebalanceInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await previewRebalanceOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
      })
    }),

  // Deprecated: retained temporarily for backward compatibility.
  exitInvestment: protectedProcedure
    .input(OrderExitInvestmentInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await prepareExitOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
        userChainType: ctx.session.chainType,
      })
    }),

  prepareRebalance: protectedProcedure
    .input(OrderPrepareRebalanceInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await prepareRebalanceOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
        userChainType: ctx.session.chainType,
      })
    }),

  finalizePreparedOrder: protectedProcedure
    .input(OrderFinalizePreparedInputSchema)
    .mutation(async ({ ctx, input }) => {
      return {
        order: await finalizePreparedOrder(input, {
          intentsAccountId: ctx.session.intentsUserId,
        }),
      }
    }),

  cancelPreparedOrder: protectedProcedure
    .input(OrderCancelPreparedInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await cancelPreparedOrder(input, {
        intentsAccountId: ctx.session.intentsUserId,
      })
    }),

  closeOpenInvestment: protectedProcedure
    .input(OrderCloseOpenInvestmentInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await closeOpenInvestment(input, {
        intentsAccountId: ctx.session.intentsUserId,
      })
    }),

  submitDepositTx: protectedProcedure
    .input(OrderSubmitDepositTxInputSchema)
    .mutation(async ({ ctx, input }) => {
      return await submitOrderDepositTx(input, {
        intentsAccountId: ctx.session.intentsUserId,
      })
    }),

  getPersistedSnapshot: publicProcedure
    .input(OrderGetPersistedSnapshotInputSchema)
    .query(async ({ input }) => {
      return await getPersistedOrderSnapshot(input)
    }),
} satisfies TRPCRouterRecord
