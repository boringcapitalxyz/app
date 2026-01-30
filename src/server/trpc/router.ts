import { createTRPCRouter } from './init'
import {
  basketsRouter,
  depositRouter,
  feedRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  baskets: basketsRouter,
  deposit: depositRouter,
  feed: feedRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
