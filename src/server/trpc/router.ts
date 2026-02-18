import { createTRPCRouter } from './init'
import {
  authRouter,
  bucketsRouter,
  depositRouter,
  feedRouter,
  intentsRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  auth: authRouter,
  buckets: bucketsRouter,
  deposit: depositRouter,
  feed: feedRouter,
  intents: intentsRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
