export function buildPreparedOrderConflictUserMessage(args: {
  nextStep: 'review' | 'refresh'
}): string {
  return args.nextStep === 'review'
    ? 'Investment state changed or an order is already in progress. Review again.'
    : 'Investment state changed or an order is already in progress. Refresh and try again.'
}

export function buildPreparedOrderResumeConflictUserMessage(args: {
  kind: 'EXIT' | 'REBALANCE'
}): string {
  return args.kind === 'EXIT'
    ? 'A different close order is already in progress. Retry with the same close settings to resume it.'
    : 'A different rebalance is already in progress. Retry with the same settings to resume it.'
}
