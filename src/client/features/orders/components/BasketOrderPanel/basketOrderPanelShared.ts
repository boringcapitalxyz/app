import type { SupportedFundingWalletType } from '@/client/features/orders/types'

export type StatusTone = 'muted' | 'error'

export const SUPPORTED_SIGNER_TYPES: ReadonlyArray<SupportedFundingWalletType> =
  ['near', 'evm', 'solana', 'webauthn']

const walletTypeLabels: Record<SupportedFundingWalletType, string> = {
  near: 'NEAR',
  evm: 'EVM',
  solana: 'SOLANA',
  webauthn: 'PASSKEY',
}

export function getWalletTypeLabel(type: SupportedFundingWalletType): string {
  return walletTypeLabels[type]
}

export function isSupportedSignerType(
  value: unknown,
): value is SupportedFundingWalletType {
  return (
    typeof value === 'string' &&
    SUPPORTED_SIGNER_TYPES.includes(value as SupportedFundingWalletType)
  )
}
