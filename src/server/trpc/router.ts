import { createTRPCRouter } from './init'
import {
  basketsRouter,
  depositRouter,
  feedRouter,
  intentsRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  baskets: basketsRouter,
  deposit: depositRouter,
  feed: feedRouter,
  intents: intentsRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
