import { createTRPCRouter } from './init'
import {
  authRouter,
  bucketsRouter,
  depositRouter,
  feedRouter,
  intentsRouter,
  leaderboardRouter,
  ordersRouter,
  portfolioRouter,
  walletRouter,
  withdrawRouter,
} from './routes'

export const trpcRouter = createTRPCRouter({
  auth: authRouter,
  buckets: bucketsRouter,
  deposit: depositRouter,
  feed: feedRouter,
  intents: intentsRouter,
  leaderboard: leaderboardRouter,
  orders: ordersRouter,
  portfolio: portfolioRouter,
  withdraw: withdrawRouter,
  wallet: walletRouter,
})

export type TRPCRouter = typeof trpcRouter
