import process from 'node:process'

import { oneClickQuote } from '@/server/integrations/oneclick'
import { getInvestmentById } from '@/server/store/investments'
import { getBucketById } from '@/server/store/buckets'
import { getInvestmentHoldings } from '@/server/services/investmentHoldings'
import { ensureOneClickConfigured } from '@/server/services/orderLifecycle.shared'
import {
  getOneClickAppFees,
  getOneClickDeadlineIso,
  getOneClickDefaults,
  parseOneClickBridgeMinAmount,
} from '@/server/utils/oneclick'

function readFlag(name: string): string | undefined {
  const idx = process.argv.indexOf(name)
  if (idx === -1) return undefined
  return process.argv[idx + 1]
}

function readCsvFlag(name: string): Array<string> {
  const raw = readFlag(name)
  if (!raw) return []
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

function readAmountFlag(name: string): Array<string> {
  return readCsvFlag(name)
}

async function resolveOriginsAndDestinations(): Promise<{
  origins: Array<string>
  destinations: Array<string>
}> {
  const investmentId = readFlag('--investment-id')
  const bucketId = readFlag('--bucket-id')

  const origins = readCsvFlag('--origins')
  const destinations = readCsvFlag('--destinations')

  if (investmentId) {
    const investment = await getInvestmentById(investmentId)
    if (!investment) {
      throw new Error(`Investment not found: ${investmentId}`)
    }

    if (origins.length === 0) {
      const holdings = await getInvestmentHoldings({ investmentId })
      origins.push(...holdings.holdings.map((holding) => holding.assetId))
    }

    if (destinations.length === 0) {
      const bucketRecord = await getBucketById(investment.bucketId, {
        bucketVersion: investment.bucketVersion,
      })
      if (!bucketRecord) {
        throw new Error(
          `Bucket not found for investment: ${investment.bucketId}`,
        )
      }
      const targetComponents =
        investment.componentsSnapshot ?? bucketRecord.bucket.components
      destinations.push(
        ...targetComponents.map((component) => component.assetId),
      )
    }
  }

  if (bucketId && destinations.length === 0) {
    const bucketRecord = await getBucketById(bucketId)
    if (!bucketRecord) {
      throw new Error(`Bucket not found: ${bucketId}`)
    }
    destinations.push(
      ...bucketRecord.bucket.components.map((component) => component.assetId),
    )
  }

  return {
    origins: Array.from(new Set(origins)),
    destinations: Array.from(new Set(destinations)),
  }
}

async function main() {
  ensureOneClickConfigured()

  const sampleAmounts = readAmountFlag('--amounts')
  const recipient = readFlag('--recipient') ?? 'probe.intents.near'
  const slippageBps = Number(readFlag('--slippage-bps') ?? '50')
  const { origins, destinations } = await resolveOriginsAndDestinations()

  if (
    origins.length === 0 ||
    destinations.length === 0 ||
    sampleAmounts.length === 0
  ) {
    throw new Error(
      'Usage: pnpm exec tsx scripts/orders/rebalance-route-probe.ts --investment-id <id> | --bucket-id <id> [--origins a,b] [--destinations x,y] --amounts 1000000,5000000 [--recipient probe.intents.near] [--slippage-bps 50]',
    )
  }

  const { referral } = getOneClickDefaults()
  const deadline = getOneClickDeadlineIso()
  const appFees = getOneClickAppFees()

  const results: Array<Record<string, unknown>> = []
  for (const originAsset of origins) {
    for (const destinationAsset of destinations) {
      if (originAsset === destinationAsset) continue

      for (const amount of sampleAmounts) {
        try {
          const res = await oneClickQuote({
            dry: true,
            depositMode: 'SIMPLE',
            swapType: 'EXACT_INPUT',
            slippageTolerance: slippageBps,
            originAsset,
            depositType: 'INTENTS',
            destinationAsset,
            amount,
            refundTo: recipient,
            refundType: 'INTENTS',
            recipient,
            recipientType: 'INTENTS',
            deadline,
            referral,
            ...(appFees ? { appFees } : {}),
            quoteWaitingTimeMs: 0,
          })

          results.push({
            originAsset,
            destinationAsset,
            amount,
            status: 'ROUTABLE',
            amountOut: res.quote.amountOut,
            amountOutFormatted: res.quote.amountOutFormatted,
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          results.push({
            originAsset,
            destinationAsset,
            amount,
            status: 'UNROUTABLE',
            minimumDetected: parseOneClickBridgeMinAmount(message) ?? '',
            error: message,
          })
        }
      }
    }
  }

  const routable = results.filter((result) => result.status === 'ROUTABLE')
  const unroutable = results.filter((result) => result.status === 'UNROUTABLE')

  console.log(`routable pairs: ${routable.length}`)
  console.table(routable)
  console.log(`unroutable pairs: ${unroutable.length}`)
  console.table(unroutable)
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
