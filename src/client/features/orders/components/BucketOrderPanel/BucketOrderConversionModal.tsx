import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { DepositToken } from '@/client/features/deposit'
import type { WithdrawPreview } from '@/client/features/withdraw/types'
import type { PresentedAppError } from '@/client/ui/state/errorPresenter'
import { useWithdrawPreview } from '@/client/features/withdraw/hooks/useWithdrawPreview'
import { useWithdrawStatus } from '@/client/features/withdraw/hooks/useWithdrawStatus'
import { useWithdrawSubmit } from '@/client/features/withdraw/hooks/useWithdrawSubmit'
import { createClientAppError } from '@/client/integrations/trpc/appError'
import { useAccount, useWallet } from '@/client/integrations/wallet'
import { Modal } from '@/client/ui/components/Modal'
import { TokenAmount } from '@/client/ui/components/TokenAmount'
import { presentAppError } from '@/client/ui/state/errorPresenter'
import { useLatestRef } from '@/client/ui/lib/useLatestRef'
import { getChainLabelFromSlug } from '@/shared/domain/assetId'

const AMOUNT_PATTERN = /^\d+(\.\d+)?$/
const SUPPORTED_CHAIN_TYPES = new Set(['evm', 'solana', 'near', 'webauthn'])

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

function normalizeChainSlug(value: string): string {
  return value.trim().toLowerCase()
}

function isValidAmount(amount: string): boolean {
  const trimmed = amount.trim()
  if (!AMOUNT_PATTERN.test(trimmed)) return false
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed > 0
}

export function BucketOrderConversionModal(props: {
  isOpen: boolean
  sourceToken: DepositToken | null
  destinationToken: DepositToken | null
  amount: string
  slippageBps: number
  intentsAccountId: string | null
  onClose: () => void
  onConverted: () => Promise<void> | void
}) {
  const wallet = useWallet()
  const account = useAccount()
  const preview = useWithdrawPreview()
  const submit = useWithdrawSubmit()
  const previewResetRef = useLatestRef(preview.previewMutation.reset)
  const submitResetRef = useLatestRef(submit.reset)

  const [statusKey, setStatusKey] = useState<{
    depositAddress: string
    depositMemo?: string
  } | null>(null)
  const [submittedPreview, setSubmittedPreview] =
    useState<WithdrawPreview | null>(null)
  const [uiError, setUiError] = useState<PresentedAppError | null>(null)

  const status = useWithdrawStatus(
    statusKey,
    props.isOpen && Boolean(statusKey?.depositAddress),
  )

  const previewInput = useMemo(() => {
    if (
      !props.sourceToken ||
      !props.destinationToken ||
      !props.intentsAccountId
    )
      return null
    if (!isValidAmount(props.amount)) return null
    return {
      intentsAccountId: props.intentsAccountId,
      originAssetId: props.sourceToken.id,
      destinationAssetId: props.destinationToken.id,
      destinationChain: normalizeChainSlug(props.destinationToken.blockchain),
      amount: props.amount.trim(),
      recipient: props.intentsAccountId,
      slippageBps: props.slippageBps,
    }
  }, [
    props.amount,
    props.destinationToken,
    props.intentsAccountId,
    props.slippageBps,
    props.sourceToken,
  ])

  const activePreview = submittedPreview ?? preview.previewMutation.data ?? null
  const previewRequestKey = previewInput ? JSON.stringify(previewInput) : null
  const lastPreviewRequestKeyRef = useRef<string | null>(null)
  const wasOpenRef = useRef(props.isOpen)

  const requestPreview = useCallback(async () => {
    if (!previewInput) {
      setUiError(
        buildUiError({
          domain: 'VALIDATION',
          reason: 'FIELD_REQUIRED',
          userMessage: 'Missing conversion inputs.',
        }),
      )
      return
    }

    setUiError(null)
    setStatusKey(null)
    setSubmittedPreview(null)

    try {
      await preview.requestPreview(previewInput)
    } catch (err) {
      setUiError(presentAppError(err))
    }
  }, [preview, previewInput])

  useEffect(() => {
    if (!props.isOpen) return
    if (!previewInput || !previewRequestKey) return
    if (lastPreviewRequestKeyRef.current === previewRequestKey) return
    lastPreviewRequestKeyRef.current = previewRequestKey
    void requestPreview()
  }, [previewInput, previewRequestKey, props.isOpen, requestPreview])

  useEffect(() => {
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = props.isOpen
    if (props.isOpen || !wasOpen) return
    setStatusKey(null)
    setSubmittedPreview(null)
    setUiError(null)
    previewResetRef.current()
    submitResetRef.current()
    lastPreviewRequestKeyRef.current = null
  }, [props.isOpen])

  const successHandledRef = useRef(false)
  useEffect(() => {
    if (!props.isOpen) {
      successHandledRef.current = false
      return
    }

    if (status.statusText !== 'SUCCESS') return
    if (!statusKey) return
    if (successHandledRef.current) return
    successHandledRef.current = true

    void Promise.resolve(props.onConverted()).finally(() => {
      props.onClose()
    })
  }, [
    props.isOpen,
    props.onClose,
    props.onConverted,
    status.statusText,
    statusKey,
  ])

  const onConvert = useCallback(async () => {
    if (!account.canMutate) {
      setUiError(
        buildUiError({
          domain: 'AUTH',
          reason: 'VIEW_MODE_READ_ONLY',
          userMessage:
            'Read-only view mode is active. Exit view mode to run conversion.',
        }),
      )
      return
    }

    if (!previewInput) {
      setUiError(
        buildUiError({
          domain: 'VALIDATION',
          reason: 'FIELD_REQUIRED',
          userMessage: 'Missing conversion inputs.',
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
            'Conversion is currently supported only for EVM, Solana, NEAR, and Passkey wallets.',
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
          userMessage: 'Connect your wallet to run conversion.',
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
      if (!prepared.statusKey) {
        void Promise.resolve(props.onConverted()).finally(() => {
          props.onClose()
        })
        return
      }
      setStatusKey(prepared.statusKey)
    } catch (err) {
      setUiError(presentAppError(err))
    }
  }, [
    account.canMutate,
    previewInput,
    props.onClose,
    props.onConverted,
    submit,
    wallet.state.address,
    wallet.state.chainType,
  ])

  if (!props.isOpen) return null

  return (
    <Modal
      isOpen={props.isOpen}
      onClose={props.onClose}
      title="Convert Then Invest"
      maxWidthClassName="max-w-2xl"
    >
      <div className="space-y-3 text-t10">
        {props.sourceToken && props.destinationToken ? (
          <div className="t-panel space-y-1">
            <div>
              <span className="text-muted">From:</span>{' '}
              {props.sourceToken.symbol} (
              {getChainLabelFromSlug(props.sourceToken.blockchain)})
            </div>
            <div>
              <span className="text-muted">To:</span>{' '}
              {props.destinationToken.symbol} (
              {getChainLabelFromSlug(props.destinationToken.blockchain)})
            </div>
            <div>
              <span className="text-muted">Amount:</span>{' '}
              <span className="font-mono">
                <TokenAmount value={props.amount.trim()} />
              </span>
            </div>
          </div>
        ) : (
          <div className="t-panel">Missing conversion route.</div>
        )}

        {activePreview ? (
          <div className="t-panel space-y-2">
            <div className="font-bold uppercase tracking-wide text-muted">
              Conversion Quote
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-1">
              <span className="text-muted">You send</span>
              <span className="font-mono">
                <TokenAmount value={activePreview.amountInFormatted} />
              </span>
              <span className="text-muted">Estimated receive</span>
              <span className="font-mono">
                <TokenAmount value={activePreview.amountOutFormatted} />
              </span>
              <span className="text-muted">Minimum receive</span>
              <span className="font-mono">
                <TokenAmount value={activePreview.minAmountOut} />
              </span>
              {activePreview.executionMode === 'NEAR_DIRECT' &&
              activePreview.feeAmountFormatted ? (
                <>
                  <span className="text-muted">Estimated fee</span>
                  <span className="font-mono">
                    <TokenAmount value={activePreview.feeAmountFormatted} />
                  </span>
                </>
              ) : null}
              <span className="text-muted">ETA</span>
              <span className="font-mono">
                ~{activePreview.timeEstimateSec}s
              </span>
            </div>
          </div>
        ) : preview.previewMutation.isPending ? (
          <div className="t-panel text-muted">Fetching conversion quote…</div>
        ) : null}

        {statusKey ? (
          <div className="t-panel space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold uppercase tracking-wide">
                Conversion Status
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
            disabled={submit.isPending}
          >
            Close
          </button>
          <button
            type="button"
            className="t-btn"
            onClick={() => {
              void requestPreview()
            }}
            disabled={preview.previewMutation.isPending || submit.isPending}
          >
            {preview.previewMutation.isPending
              ? 'Refreshing…'
              : 'Refresh quote'}
          </button>
          <button
            type="button"
            className="t-btn t-btn-primary"
            onClick={() => {
              void onConvert()
            }}
            disabled={
              submit.isPending ||
              preview.previewMutation.isPending ||
              !previewInput ||
              !activePreview ||
              (Boolean(statusKey) && !status.isTerminal)
            }
          >
            {submit.isPending ? 'Converting…' : 'Convert'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
