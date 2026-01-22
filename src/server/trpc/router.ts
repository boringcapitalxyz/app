import { createTRPCRouter } from './init'
import {
  basketsRouter,
  feedRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  baskets: basketsRouter,
  feed: feedRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
