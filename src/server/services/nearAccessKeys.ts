import { NearRpcError, nearMainnetRpc } from '@/server/integrations/nearRpc'

const ACCESS_KEY_MISSING_RE =
  /access key.*does not exist|does not exist while viewing access key/i

type ViewAccessKeyResult = {
  permission?: 'FullAccess' | { FunctionCall: unknown }
}

export async function nearAccountHasAccessKey(args: {
  accountId: string
  publicKey: string
  requireFullAccess?: boolean
}): Promise<boolean> {
  try {
    const res = await nearMainnetRpc('query', {
      request_type: 'view_access_key',
      finality: 'final',
      account_id: args.accountId,
      public_key: args.publicKey,
    })

    if (!res || typeof res !== 'object') {
      throw new Error('Malformed view_access_key response')
    }

    if (args.requireFullAccess) {
      return (res as ViewAccessKeyResult).permission === 'FullAccess'
    }

    return true
  } catch (err) {
    if (
      err instanceof NearRpcError &&
      ACCESS_KEY_MISSING_RE.test(err.message)
    ) {
      return false
    }
    throw err
  }
}
