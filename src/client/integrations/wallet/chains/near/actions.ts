import type { ConnectorAction } from '@hot-labs/near-connect'

export const TGas = 1_000_000_000_000n

export function functionCallAction(
  methodName: string,
  args: object,
  gas: bigint,
  deposit: bigint,
): ConnectorAction {
  return {
    type: 'FunctionCall',
    params: {
      methodName,
      args,
      gas: gas.toString(),
      deposit: deposit.toString(),
    },
  }
}
