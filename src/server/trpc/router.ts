import { createTRPCRouter } from './init'
import {
  basketsRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  baskets: basketsRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
