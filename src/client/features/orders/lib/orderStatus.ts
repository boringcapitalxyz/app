import type { OrderStatus } from '@/shared/domain/types'

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>([
  'SUCCESS',
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])

const FAILURE_ORDER_STATUSES = new Set<OrderStatus>([
  'FAILED',
  'REFUNDED',
  'INCOMPLETE_DEPOSIT',
])

export function isTerminalOrderStatus(
  status: OrderStatus | string | null | undefined,
): status is OrderStatus {
  if (!status) return false
  return TERMINAL_ORDER_STATUSES.has(status as OrderStatus)
}

export function isFailureOrderStatus(
  status: OrderStatus | string | null | undefined,
): status is OrderStatus {
  if (!status) return false
  return FAILURE_ORDER_STATUSES.has(status as OrderStatus)
}

export function isInProgressOrderStatus(
  status: OrderStatus | string | null | undefined,
): boolean {
  if (!status) return false
  return !isTerminalOrderStatus(status)
}
