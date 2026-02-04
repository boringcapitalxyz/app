import type { ChainType } from '@/client/integrations/wallet'

export type SupportedFundingWalletType = Extract<
  ChainType,
  'near' | 'evm' | 'solana' | 'webauthn'
>
