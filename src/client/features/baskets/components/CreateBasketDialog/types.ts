import type { Basket } from '@/shared/domain/types'

export type BasketComponentTokenOption = {
  id: string
  symbol: string
  blockchain: string
  icon?: string
}

export type BasketComponent = Basket['components'][number]

export type GroupedBasketComponentTokenRow = BasketComponentTokenOption & {
  chainAbbr: string
  chainIconSrc: string | null
}

export type GroupedBasketComponentTokenOption = {
  tokenKey: string
  symbol: string
  icon?: string
  hasMultipleChains: boolean
  rows: Array<GroupedBasketComponentTokenRow>
}
