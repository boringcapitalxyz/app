import {
  Chains,
  IntentsSDK,
  createNearWithdrawalRoute,
} from '@defuse-protocol/intents-sdk'
import { configsByEnvironment } from '@defuse-protocol/internal-utils'
import type {
  FeeEstimation,
  IntentPrimitive,
  WithdrawalParams,
} from '@defuse-protocol/intents-sdk'

import { getServerEnv } from '@/server/env'
import {
  getSolverRelayApiKey,
  getSolverRelayProxyBaseUrl,
} from '@/server/integrations/solverRelay'
import { getOneClickDefaults } from '@/server/utils/oneclick'
import { normalizeNearDirectWithdrawalError } from '@/server/integrations/withdrawDirectErrors'

let intentsSdk: IntentsSDK | null = null

function getIntentsSdk(): IntentsSDK {
  if (intentsSdk) return intentsSdk

  const env = getServerEnv()
  const referral = getOneClickDefaults().referral
  const nearRpcUrl = env.FASTNEAR_MAINNET_RPC_URL
  const solverRelayBaseURL = getSolverRelayProxyBaseUrl()
  const solverRelayApiKey = getSolverRelayApiKey()
  const intentsEnv = {
    ...configsByEnvironment.production,
    solverRelayBaseURL: solverRelayBaseURL.replace(/\/$/, ''),
  }

  intentsSdk = new IntentsSDK({
    env: intentsEnv,
    referral,
    ...(solverRelayApiKey ? { solverRelayApiKey } : {}),
    ...(nearRpcUrl
      ? {
          rpc: {
            [Chains.Near]: [nearRpcUrl],
          },
        }
      : {}),
  })

  return intentsSdk
}

function buildNearDirectWithdrawalParams(args: {
  assetId: string
  amountBase: bigint
  recipient: string
}): WithdrawalParams {
  return {
    assetId: args.assetId.trim(),
    amount: args.amountBase,
    destinationAddress: args.recipient.trim().toLowerCase(),
    feeInclusive: true,
    routeConfig: createNearWithdrawalRoute(),
  }
}

export type NearDirectWithdrawalEstimate = {
  withdrawalParams: WithdrawalParams
  feeEstimation: FeeEstimation
  feeAmountBase: bigint
  amountOutBase: bigint
}

export async function estimateNearDirectWithdrawal(args: {
  assetId: string
  amountBase: bigint
  recipient: string
}): Promise<NearDirectWithdrawalEstimate> {
  const sdk = getIntentsSdk()
  const withdrawalParams = buildNearDirectWithdrawalParams(args)
  try {
    const feeEstimation = await sdk.estimateWithdrawalFee({ withdrawalParams })
    const feeAmountBase = feeEstimation.amount
    const amountOutBase = args.amountBase - feeAmountBase

    return {
      withdrawalParams,
      feeEstimation,
      feeAmountBase,
      amountOutBase,
    }
  } catch (err) {
    throw normalizeNearDirectWithdrawalError(err)
  }
}

export async function buildNearDirectWithdrawalIntents(args: {
  assetId: string
  amountBase: bigint
  recipient: string
}): Promise<
  NearDirectWithdrawalEstimate & { intents: Array<IntentPrimitive> }
> {
  try {
    const sdk = getIntentsSdk()
    const estimate = await estimateNearDirectWithdrawal(args)
    const intents = await sdk.createWithdrawalIntents({
      withdrawalParams: estimate.withdrawalParams,
      feeEstimation: estimate.feeEstimation,
    })

    return {
      ...estimate,
      intents,
    }
  } catch (err) {
    throw normalizeNearDirectWithdrawalError(err)
  }
}
