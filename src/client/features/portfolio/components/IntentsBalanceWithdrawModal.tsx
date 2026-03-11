import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'
import { useQuery } from '@tanstack/react-query'

import {
  buildWithdrawNetworkOptions,
  pickWithdrawDestination,
} from './withdrawRoutes'
import type { DepositToken } from '@/client/features/deposit'
import type { WithdrawPreview } from '@/client/features/withdraw/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { useWithdrawPreview } from '@/client/features/withdraw/hooks/useWithdrawPreview'
import { useWithdrawStatus } from '@/client/features/withdraw/hooks/useWithdrawStatus'
import { useWithdrawSubmit } from '@/client/features/withdraw/hooks/useWithdrawSubmit'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { ChainSlugRadioGroup } from '@/client/ui/components/ChainSlugRadioGroup'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { formatBaseUnits } from '@/shared/domain/units'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'

const AMOUNT_PATTERN = /^\d+(\.\d+)?$/
const SUPPORTED_CHAIN_TYPES = new Set(['evm', 'solana', 'near', 'webauthn'])
const AUTO_PREVIEW_DEBOUNCE_MS = 400

type SupportedChainType = 'evm' | 'solana' | 'near' | 'webauthn'

function buildUiError(args: Parameters<typeof createClientAppError>[0]) {
  return presentAppError(createClientAppError(args))
}

function toSupportedChainType(
  value: string | undefined,
): SupportedChainType | null {
  if (!value) return null
  if (!SUPPORTED_CHAIN_TYPES.has(value)) return null
  return value as SupportedChainType
}

function isValidAmount(amount: string): boolean {
  const trimmed = amount.trim()
  if (!AMOUNT_PATTERN.test(trimmed)) return false
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed > 0
}

function trimFractionDigits(raw: string, maxFractionDigits: number): string {
  const [whole, frac] = raw.split('.')
  if (!frac) return raw
  const trimmed = frac.slice(0, Math.max(0, maxFractionDigits))
  return trimmed.length ? `${whole}.${trimmed}` : whole
}

export function IntentsBalanceWithdrawModal(props: {
  isOpen: boolean
  originToken: DepositToken | null
  originBalanceBase: bigint | null
  intentsAccountId: string | null
  availableTokens: Array<DepositToken>
  onClose: () => void
  onSuccess?: () => Promise<void> | void
}) {
  const trpc = useTRPC()
  const wallet = useWallet()
  const account = useAccount()
  const preview = useWithdrawPreview()
  const submit = useWithdrawSubmit()
  const previewResetRef = useLatestRef(preview.previewMutation.reset)
  const submitResetRef = useLatestRef(submit.reset)

  const [amount, setAmount] = useState('')
  const [recipient, setRecipient] = useState('')
  const [selectedChainSlug, setSelectedChainSlug] = useState('')
  const [statusKey, setStatusKey] = useState<{
    depositAddress: string
    depositMemo?: string
  } | null>(null)
  const [submittedPreview, setSubmittedPreview] =
    useState<WithdrawPreview | null>(null)
  const [quotedPreview, setQuotedPreview] = useState<WithdrawPreview | null>(
    null,
  )
  const [uiError, setUiError] = useState<PresentedAppError | null>(null)
  const [lastQuotedInputKey, setLastQuotedInputKey] = useState<string | null>(
    null,
  )

  const routeTokensQuery = useQuery({
    ...trpc.withdraw.routeTokens.queryOptions({
      originAssetId: props.originToken?.id ?? 'missing',
    }),
    enabled: props.isOpen && Boolean(props.originToken?.id),
  })

  const tokensForRoutes = useMemo(() => {
    const mergedByIdAndChain = new Map<string, DepositToken>()
    const keyOf = (token: DepositToken): string => {
      return `${token.id}:${token.blockchain.trim().toLowerCase()}`
    }

    for (const token of props.availableTokens) {
      mergedByIdAndChain.set(keyOf(token), token)
    }

    for (const token of routeTokensQuery.data?.tokens ?? []) {
      const key = keyOf(token)
      const existing = mergedByIdAndChain.get(key)
      if (!existing) {
        mergedByIdAndChain.set(key, token)
        continue
      }
      mergedByIdAndChain.set(key, {
        ...existing,
        ...token,
      })
    }

    if (props.originToken) {
      const key = keyOf(props.originToken)
      const existing = mergedByIdAndChain.get(key)
      mergedByIdAndChain.set(key, {
        ...(existing ?? {}),
        ...props.originToken,
      })
    }

    return Array.from(mergedByIdAndChain.values())
  }, [props.availableTokens, props.originToken, routeTokensQuery.data?.tokens])

  const networkOptions = useMemo(() => {
    if (!props.originToken) return []
    return buildWithdrawNetworkOptions({
      tokens: tokensForRoutes,
      originToken: props.originToken,
    })
  }, [props.originToken, tokensForRoutes])

  const previewInput = useMemo(() => {
    if (!props.originToken || !props.intentsAccountId) return null
    if (!isValidAmount(amount)) return null
    const destination = pickWithdrawDestination({
      options: networkOptions,
      selectedChainSlug,
    })
    if (!destination) return null
    const trimmedRecipient = recipient.trim()
    if (!trimmedRecipient) return null
    return {
      intentsAccountId: props.intentsAccountId,
      originAssetId: props.originToken.id,
      destinationAssetId: destination.destinationAssetId,
      destinationChain: destination.destinationChain,
      amount: amount.trim(),
      recipient: trimmedRecipient,
      slippageBps: 50,
    }
  }, [
    amount,
    networkOptions,
    props.intentsAccountId,
    props.originToken,
    recipient,
    selectedChainSlug,
  ])

  const previewInputKey = previewInput ? JSON.stringify(previewInput) : null
  const activePreview = submittedPreview ?? quotedPreview ?? null
  const previewOriginAssetId = previewInput?.originAssetId ?? null
  const previewDestinationAssetId = previewInput?.destinationAssetId ?? null
  const previewDestinationChain = previewInput?.destinationChain ?? null
  const isPreviewCurrent = Boolean(
    previewInput &&
    previewInputKey &&
    activePreview &&
    lastQuotedInputKey === previewInputKey &&
    activePreview.originAssetId === previewOriginAssetId &&
    activePreview.destinationAssetId === previewDestinationAssetId &&
    (activePreview.destinationChain ?? previewDestinationChain) ===
      previewDestinationChain,
  )
  const activePreviewDestinationAssetId =
    activePreview?.destinationAssetId ?? previewDestinationAssetId
  const activePreviewDestinationToken = useMemo(() => {
    if (!activePreviewDestinationAssetId) return null
    return (
      tokensForRoutes.find(
        (token) => token.id === activePreviewDestinationAssetId,
      ) ?? null
    )
  }, [activePreviewDestinationAssetId, tokensForRoutes])
  const minAmountOutDisplay = useMemo(() => {
    if (!activePreview) return null
    const destinationDecimals = activePreviewDestinationToken?.decimals
    if (typeof destinationDecimals !== 'number') {
      return activePreview.minAmountOut
    }
    try {
      return formatBaseUnits(
        BigInt(activePreview.minAmountOut),
        destinationDecimals,
      )
    } catch {
      return activePreview.minAmountOut
    }
  }, [activePreview, activePreviewDestinationToken?.decimals])

  const status = useWithdrawStatus(
    statusKey,
    props.isOpen && Boolean(statusKey?.depositAddress),
  )
  const wasOpenRef = useRef(props.isOpen)
  const autoPreviewKeyRef = useRef<string | null>(null)
  const autoPreviewTimeoutRef = useRef<number | null>(null)
  const previewRequestVersionRef = useRef(0)

  const requestPreview = useCallback(async () => {
    if (!previewInput || !previewInputKey) {
      setUiError(
        buildUiError({
          domain: 'VALIDATION',
          reason: 'FIELD_REQUIRED',
          userMessage: 'Enter amount, recipient, and destination network.',
        }),
      )
      return
    }

    const requestVersion = previewRequestVersionRef.current + 1
    previewRequestVersionRef.current = requestVersion

    setUiError(null)
    setStatusKey(null)
    setSubmittedPreview(null)

    try {
      const nextPreview = await preview.requestPreview(previewInput)
      if (previewRequestVersionRef.current !== requestVersion) return
      setQuotedPreview(nextPreview)
      setLastQuotedInputKey(previewInputKey)
    } catch (err) {
      if (previewRequestVersionRef.current !== requestVersion) return
      setLastQuotedInputKey(null)
      setUiError(presentAppError(err))
    }
  }, [preview, previewInput, previewInputKey])

  useEffect(() => {
    if (!props.isOpen) return
    if (!previewInputKey) return
    if (autoPreviewKeyRef.current === previewInputKey) return
    autoPreviewKeyRef.current = previewInputKey
    if (autoPreviewTimeoutRef.current !== null) {
      window.clearTimeout(autoPreviewTimeoutRef.current)
    }
    autoPreviewTimeoutRef.current = window.setTimeout(() => {
      autoPreviewTimeoutRef.current = null
      void requestPreview()
    }, AUTO_PREVIEW_DEBOUNCE_MS)

    return () => {
      if (autoPreviewTimeoutRef.current !== null) {
        window.clearTimeout(autoPreviewTimeoutRef.current)
        autoPreviewTimeoutRef.current = null
      }
    }
  }, [previewInputKey, props.isOpen, requestPreview])

  const openKey =
    props.isOpen && props.originToken && props.originBalanceBase !== null
      ? `${props.originToken.id}:${props.originBalanceBase.toString()}`
      : null
  const openedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!props.isOpen || !props.originToken || props.originBalanceBase === null)
      return
    if (openedRef.current === openKey) return
    openedRef.current = openKey

    const initialAmount = trimFractionDigits(
      formatBaseUnits(props.originBalanceBase, props.originToken.decimals),
      12,
    )
    setAmount(initialAmount)
    setRecipient('')
    setSelectedChainSlug(props.originToken.blockchain.trim().toLowerCase())
    setStatusKey(null)
    setSubmittedPreview(null)
    setQuotedPreview(null)
    setUiError(null)
    setLastQuotedInputKey(null)
    autoPreviewKeyRef.current = null
    previewRequestVersionRef.current += 1
    if (autoPreviewTimeoutRef.current !== null) {
      window.clearTimeout(autoPreviewTimeoutRef.current)
      autoPreviewTimeoutRef.current = null
    }
    previewResetRef.current()
    submitResetRef.current()
  }, [openKey, props.isOpen, props.originBalanceBase, props.originToken])

  useEffect(() => {
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = props.isOpen
    if (props.isOpen || !wasOpen) return

    openedRef.current = null
    autoPreviewKeyRef.current = null
    setStatusKey(null)
    setSubmittedPreview(null)
    setQuotedPreview(null)
    setUiError(null)
    setLastQuotedInputKey(null)
    previewRequestVersionRef.current += 1
    if (autoPreviewTimeoutRef.current !== null) {
      window.clearTimeout(autoPreviewTimeoutRef.current)
      autoPreviewTimeoutRef.current = null
    }
    previewResetRef.current()
    submitResetRef.current()
  }, [props.isOpen])

  useEffect(() => {
    if (!props.isOpen) return
    if (!networkOptions.length) {
      setSelectedChainSlug('')
      return
    }
    if (networkOptions.some((option) => option.chainSlug === selectedChainSlug))
      return
    setSelectedChainSlug(networkOptions[0]?.chainSlug ?? '')
  }, [networkOptions, props.isOpen, selectedChainSlug])

  const successHandledRef = useRef(false)
  useEffect(() => {
    if (!props.isOpen) {
      successHandledRef.current = false
      return
    }
    if (!statusKey) return
    if (status.statusText !== 'SUCCESS') return
    if (successHandledRef.current) return
    successHandledRef.current = true

    void Promise.resolve(props.onSuccess?.()).finally(() => {
      props.onClose()
    })
  }, [props.isOpen, props.onClose, props.onSuccess, status.statusText])

  const onWithdraw = useCallback(async () => {
    if (!account.canMutate) {
      setUiError(
        buildUiError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage:
            'Read-only view mode is active. Exit view mode to withdraw.',
        }),
      )
      return
    }

    if (!previewInput) {
      setUiError(
        buildUiError({
          domain: 'VALIDATION',
          reason: 'FIELD_REQUIRED',
          userMessage: 'Enter amount, recipient, and destination network.',
        }),
      )
      return
    }

    if (!isPreviewCurrent) {
      setUiError(
        buildUiError({
          domain: 'ORDER',
          reason: 'QUOTE_EXPIRED',
          userMessage: 'Quote is stale. Refresh quote before withdrawing.',
        }),
      )
      return
    }

    const chainType = toSupportedChainType(wallet.state.chainType)
    if (!chainType) {
      setUiError(
        buildUiError({
          domain: 'WALLET',
          reason: 'CHAIN_UNSUPPORTED',
          userMessage:
            'Withdraw is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
        }),
      )
      return
    }

    const userAddress = wallet.state.address?.trim()
    if (!userAddress) {
      setUiError(
        buildUiError({
          domain: 'WALLET',
          reason: 'CHAIN_ADDRESS_REQUIRED',
          userMessage: 'Connect your wallet to withdraw.',
        }),
      )
      return
    }

    setUiError(null)

    try {
      const prepared = await submit.submitWithdraw({
        ...previewInput,
        userAddress,
        userChainType: chainType,
      })
      setSubmittedPreview(prepared.preview)
      setStatusKey(prepared.statusKey)
    } catch (err) {
      setUiError(presentAppError(err))
    }
  }, [
    account.canMutate,
    isPreviewCurrent,
    previewInput,
    submit,
    wallet.state.address,
    wallet.state.chainType,
  ])

  const isDialogBusy = submit.isPending

  return (
    <Dialog
      open={props.isOpen}
      onClose={() => {
        if (isDialogBusy) return
        props.onClose()
      }}
      className="relative z-[95]"
    >
      <DialogBackdrop className="fixed inset-0 bg-ink/40" />
      <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
        <DialogPanel className="w-full max-w-xl border border-ink bg-paper p-3">
          <div className="flex items-start justify-between gap-3">
            <DialogTitle className="text-t12 font-bold">WITHDRAW</DialogTitle>
            <button
              type="button"
              className="t-btn disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isDialogBusy}
              onClick={props.onClose}
            >
              ✕
            </button>
          </div>

          <div className="mt-3 space-y-3 text-t10">
            {props.originToken && props.originBalanceBase !== null ? (
              <div className="t-panel space-y-1">
                <div>
                  <span className="text-muted">From:</span>{' '}
                  {props.originToken.symbol} (
                  {getChainLabelFromSlug(props.originToken.blockchain)})
                </div>
                <div>
                  <span className="text-muted">Available:</span>{' '}
                  <span className="font-mono">
                    {trimFractionDigits(
                      formatBaseUnits(
                        props.originBalanceBase,
                        props.originToken.decimals,
                      ),
                      12,
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <div className="t-panel">Missing withdraw row.</div>
            )}

            <label className="flex flex-col gap-1">
              <span className="font-bold">Amount</span>
              <input
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value)
                }}
                inputMode="decimal"
                placeholder="0.00"
                className="t-input w-full"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-bold">Destination network</span>
              {networkOptions.length > 0 ? (
                <ChainSlugRadioGroup
                  value={selectedChainSlug}
                  onChange={setSelectedChainSlug}
                  ariaLabel="Destination network"
                  testId="withdraw-destination-network"
                  options={networkOptions.map((option) => ({
                    slug: option.chainSlug,
                    label: `${option.chainAbbr} (${option.chainLabel})`,
                  }))}
                />
              ) : (
                <div className="t-panel text-muted">
                  No destination network options available for this token.
                </div>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-bold">Recipient</span>
              <input
                value={recipient}
                onChange={(e) => {
                  setRecipient(e.target.value)
                }}
                placeholder="Wallet address"
                className="t-input w-full"
              />
            </label>

            {activePreview ? (
              <div className="t-panel space-y-2">
                <div className="font-bold uppercase tracking-wide text-muted">
                  Withdraw Quote
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-1">
                  <span className="text-muted">You send</span>
                  <span className="font-mono">
                    {activePreview.amountInFormatted}
                  </span>
                  <span className="text-muted">Estimated receive</span>
                  <span className="font-mono">
                    {activePreview.amountOutFormatted}
                  </span>
                  <span className="text-muted">Minimum receive</span>
                  <span className="font-mono">
                    {minAmountOutDisplay ?? activePreview.minAmountOut}
                  </span>
                  <span className="text-muted">ETA</span>
                  <span className="font-mono">
                    ~{activePreview.timeEstimateSec}s
                  </span>
                </div>
              </div>
            ) : preview.previewMutation.isPending ? (
              <div className="t-panel text-muted">Fetching withdraw quote…</div>
            ) : null}

            {previewInput &&
            !preview.previewMutation.isPending &&
            activePreview &&
            !isPreviewCurrent ? (
              <div className="t-panel text-t9 text-muted">
                Quote inputs changed. Refresh quote before withdrawing.
              </div>
            ) : null}

            {statusKey ? (
              <div className="t-panel space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase tracking-wide">
                    Withdraw Status
                  </span>
                  <span className="t-badge">
                    {status.statusText ??
                      (status.statusQuery.isLoading ? 'CHECKING' : 'PENDING')}
                  </span>
                </div>
                <div className="text-t9 text-muted">
                  {status.status?.updatedAt
                    ? `Updated: ${new Date(status.status.updatedAt).toLocaleString()}`
                    : 'Waiting for first status update…'}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    className="t-btn"
                    onClick={() => {
                      void status.refreshStatus()
                    }}
                  >
                    {status.isTerminal ? 'Refresh' : 'Refresh now'}
                  </button>
                </div>
              </div>
            ) : null}

            {!account.canMutate ? (
              <div className="t-panel text-t9 text-muted">
                Read-only view mode is active. Exit view mode to withdraw.
              </div>
            ) : null}

            {uiError ? (
              <div className="t-panel">
                <span className="font-bold">Error:</span> {uiError.message}
                {uiError.requestId ? (
                  <div className="mt-1 text-t9 text-muted">
                    Request: {uiError.requestId}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="t-btn"
                onClick={props.onClose}
                disabled={isDialogBusy}
              >
                Close
              </button>
              <button
                type="button"
                className="t-btn"
                onClick={() => {
                  void requestPreview()
                }}
                disabled={
                  submit.isPending ||
                  preview.previewMutation.isPending ||
                  !previewInput
                }
              >
                {preview.previewMutation.isPending
                  ? 'Refreshing…'
                  : 'Refresh quote'}
              </button>
              <button
                type="button"
                className="t-btn t-btn-primary"
                onClick={() => {
                  void onWithdraw()
                }}
                disabled={
                  submit.isPending ||
                  preview.previewMutation.isPending ||
                  !previewInput ||
                  !isPreviewCurrent ||
                  !activePreview ||
                  !account.canMutate ||
                  (Boolean(statusKey) && !status.isTerminal)
                }
              >
                {submit.isPending ? 'Withdrawing…' : 'Withdraw'}
              </button>
            </div>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  )
}
