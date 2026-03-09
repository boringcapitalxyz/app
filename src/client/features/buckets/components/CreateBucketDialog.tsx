import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from '@headlessui/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from '@tanstack/react-form'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef } from 'react'

import { BucketWeightsEditor } from './BucketWeightsEditor'
import { ComponentTokenPicker } from './CreateBucketDialog/ComponentTokenPicker'
import {
  filterAddableComponentTokens,
  getAddableComponentTokens,
  getComponentTokenById,
  groupAddableComponentTokens,
  normalizeComponentTokenOptions,
  resolvePendingTokenId,
} from './CreateBucketDialog/tokenPickerViewModel'
import { useCreateBucketDialogState } from './CreateBucketDialog/useCreateBucketDialogState'
import {
  MAX_BUCKET_COMPONENTS,
  assertCanSubmitCreateBucket,
  getComponentsValidationError,
  required,
} from './CreateBucketDialog/validation'
import { TOTAL_WEIGHT_BPS, normalizeComponentsToTotal } from './bucketWeights'
import { useBucketWeightsEditor } from './useBucketWeightsEditor'
import type { BucketComponentTokenOption } from './CreateBucketDialog/types'

import type { Bucket } from '@/shared/domain/types'
import type { FieldError } from '@/shared/errors'
import { useTRPC } from '@/client/integrations/trpc/react'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { AppErrorPanel } from '@/client/ui/components/AppErrorPanel'
import { presentAppError } from '@/client/ui/state/errorPresenter'

type FormValues = {
  name: string
}

const DEFAULT_FORM_VALUES: FormValues = {
  name: '',
}

function firstPresentedError(errors: Array<unknown> | undefined) {
  for (const error of errors ?? []) {
    if (!error) continue
    return presentAppError(error)
  }

  return null
}

function findFieldError(
  errors: Array<unknown> | undefined,
  field: string,
): FieldError | null {
  for (const error of errors ?? []) {
    const fieldError = presentAppError(error).fieldErrors.find(
      (entry) => entry.field === field,
    )
    if (fieldError) {
      return fieldError
    }
  }

  return null
}

export function CreateBucketDialog({ openSignal }: { openSignal?: number }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const auth = useAppAuth()
  const navigate = useNavigate()

  const {
    componentsTouched,
    consumeOpenSignal,
    isOpen,
    pendingTokenId,
    resetPickerState,
    setComponentsTouched,
    setIsOpen,
    setPendingTokenId,
    setTokenSearch,
    tokenSearch,
  } = useCreateBucketDialogState()

  const componentTokensQuery = useQuery({
    ...trpc.buckets.componentTokens.queryOptions(),
    enabled: isOpen,
  })

  const weights = useBucketWeightsEditor({ initialComponents: [] })
  const {
    activeBoundaryIdx,
    autoAdjustToTotal,
    barRef,
    boundaries,
    components,
    editingAssetId,
    onBoundaryPointerDown,
    onBoundaryPointerMove,
    onBoundaryPointerUpOrCancel,
    onWeightBlur,
    onWeightChange,
    onWeightFocus,
    replaceComponents,
    totalBps,
    weightDrafts,
  } = weights

  const componentsRef = useRef(components)

  useEffect(() => {
    componentsRef.current = components
  }, [components])

  const listQuery = trpc.buckets.list.queryOptions()
  const previousListRef = useRef<Array<Bucket> | undefined>(undefined)

  const createMutation = useMutation({
    ...trpc.buckets.create.mutationOptions(),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: listQuery.queryKey })

      previousListRef.current = queryClient.getQueryData<Array<Bucket>>(
        listQuery.queryKey,
      )

      const optimisticBucket: Bucket = {
        id: input.id,
        name: input.name,
        description: '',
        riskTag: 'custom',
        benchmarkIds: ['bitcoin', 'sp500', 'gold'],
        components: input.components.map((c) => ({
          assetId: c.assetId,
          weightBps: c.weightBps,
        })),
      }

      queryClient.setQueryData(listQuery.queryKey, (old) => {
        const list = Array.isArray(old) ? old : []
        if (list.some((b) => b.id === optimisticBucket.id)) return list
        return [optimisticBucket, ...list]
      })

      return undefined
    },
    onError: () => {
      const previousList = previousListRef.current
      previousListRef.current = undefined

      if (previousList === undefined) {
        queryClient.removeQueries({ queryKey: listQuery.queryKey })
        return
      }

      queryClient.setQueryData(listQuery.queryKey, previousList)
    },
    onSuccess: async (created, input) => {
      queryClient.setQueryData(listQuery.queryKey, (old) => {
        const list = Array.isArray(old) ? old : []
        const idx = list.findIndex((b) => b.id === input.id)
        if (idx === -1) return [created.bucket, ...list]

        const next = [...list]
        next[idx] = created.bucket
        return next
      })

      await queryClient.invalidateQueries({ queryKey: listQuery.queryKey })
      previousListRef.current = undefined
      navigate({
        to: '/portfolio/investments/$id',
        params: { id: created.investmentId },
      })
    },
  })

  const form = useForm({
    defaultValues: DEFAULT_FORM_VALUES,
    onSubmit: async ({ value }) => {
      const currentComponents = componentsRef.current
      const submission = assertCanSubmitCreateBucket({
        components: currentComponents,
        hasSession: Boolean(auth.session),
        name: value.name,
      })

      await createMutation.mutateAsync({
        id: submission.bucketId,
        name: submission.name,
        components: submission.components,
      })

      setIsOpen(false)
    },
  })

  const resetDialogState = useCallback(() => {
    createMutation.reset()
    form.reset(DEFAULT_FORM_VALUES)
    replaceComponents([])
    resetPickerState()
  }, [createMutation, form, replaceComponents, resetPickerState])

  const onClose = useCallback(() => {
    resetDialogState()
    setIsOpen(false)
  }, [resetDialogState, setIsOpen])

  useEffect(() => {
    if (!consumeOpenSignal(openSignal)) return
    if (!auth.isLoggedIn) return

    resetDialogState()
    setIsOpen(true)
  }, [
    auth.isLoggedIn,
    consumeOpenSignal,
    openSignal,
    resetDialogState,
    setIsOpen,
  ])

  const componentTokenOptions: Array<BucketComponentTokenOption> =
    normalizeComponentTokenOptions(componentTokensQuery.data ?? [])

  const componentTokenById = useMemo(() => {
    return getComponentTokenById(componentTokenOptions)
  }, [componentTokenOptions])

  const addableTokens = useMemo(() => {
    return getAddableComponentTokens(componentTokenOptions, components)
  }, [componentTokenOptions, components])

  const filteredAddableTokens = useMemo(() => {
    return filterAddableComponentTokens(addableTokens, tokenSearch)
  }, [addableTokens, tokenSearch])

  const groupedFilteredAddableTokens = useMemo(() => {
    return groupAddableComponentTokens(filteredAddableTokens)
  }, [filteredAddableTokens])

  useEffect(() => {
    if (!isOpen) return

    const nextPendingTokenId = resolvePendingTokenId(
      pendingTokenId,
      groupedFilteredAddableTokens,
    )
    if (nextPendingTokenId === pendingTokenId) return

    setPendingTokenId(nextPendingTokenId)
  }, [groupedFilteredAddableTokens, isOpen, pendingTokenId, setPendingTokenId])

  const pendingToken = pendingTokenId
    ? (componentTokenById.get(pendingTokenId) ?? null)
    : null

  const addComponentToken = useCallback(
    (tokenId: string) => {
      const token = componentTokenById.get(tokenId)
      if (!token) return

      const currentComponents = components
      if (currentComponents.some((c) => c.assetId === token.id)) return
      if (currentComponents.length >= MAX_BUCKET_COMPONENTS) return

      setComponentsTouched(true)

      const nextWeightBps =
        currentComponents.length === 0
          ? TOTAL_WEIGHT_BPS
          : Math.round(TOTAL_WEIGHT_BPS / (currentComponents.length + 1))
      const remaining = TOTAL_WEIGHT_BPS - nextWeightBps
      const normalized = normalizeComponentsToTotal(
        currentComponents,
        remaining,
      )

      replaceComponents([
        ...normalized,
        {
          assetId: token.id,
          weightBps: nextWeightBps,
          token: { symbol: token.symbol, icon: token.icon },
        },
      ])
    },
    [componentTokenById, components, replaceComponents, setComponentsTouched],
  )

  const componentsError = useMemo(() => {
    const error = getComponentsValidationError(components)
    return error ? presentAppError(error) : null
  }, [components])
  const componentTokensError = componentTokensQuery.isError
    ? presentAppError(componentTokensQuery.error)
    : null

  return (
    <>
      <Dialog open={isOpen} onClose={onClose} className="relative z-[90]">
        <DialogBackdrop className="fixed inset-0 bg-ink/40" />

        <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
          <DialogPanel className="w-full max-w-2xl border border-ink bg-paper p-3">
            <div className="flex items-start justify-between gap-3">
              <DialogTitle className="text-t12 font-bold">
                Create bucket
              </DialogTitle>
              <button type="button" className="t-btn" onClick={onClose}>
                ✕
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void form.handleSubmit()
              }}
            >
              <form.Field
                name="name"
                validators={{ onChange: ({ value }) => required(value) }}
              >
                {(field) => {
                  const nameError = field.state.meta.isTouched
                    ? findFieldError(field.state.meta.errors, 'name')
                    : null
                  return (
                    <label className="block">
                      <div className="text-t9 font-bold uppercase tracking-wide">
                        Name
                      </div>
                      <input
                        className="t-input mt-1 w-full"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="My bucket"
                        autoComplete="off"
                        inputMode="text"
                      />
                      {nameError ? (
                        <div className="mt-1 text-t9 text-red-700">
                          {nameError.user.message}
                        </div>
                      ) : null}
                    </label>
                  )
                }}
              </form.Field>

              <div className="t-panel">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="t-panel-title">Components</div>
                    <div className="mt-0.5 text-t9 text-muted">
                      Select tokens and adjust weights (must be 100% total).
                    </div>
                  </div>
                </div>

                <ComponentTokenPicker
                  addableTokens={addableTokens}
                  componentTokenOptions={componentTokenOptions}
                  groupedFilteredAddableTokens={groupedFilteredAddableTokens}
                  isLoading={componentTokensQuery.isLoading}
                  isError={componentTokensQuery.isError}
                  errorMessage={componentTokensError?.message}
                  maxComponentsReached={
                    components.length >= MAX_BUCKET_COMPONENTS
                  }
                  pendingToken={pendingToken}
                  pendingTokenId={pendingTokenId}
                  tokenSearch={tokenSearch}
                  onSelectToken={(next) => {
                    setPendingTokenId(next)
                    addComponentToken(next)
                  }}
                  onTokenSearchChange={setTokenSearch}
                  onAddPendingToken={() => {
                    if (!pendingToken) return
                    addComponentToken(pendingToken.id)
                  }}
                />

                {components.length ? (
                  <div className="mt-3">
                    <BucketWeightsEditor
                      activeBoundaryIdx={activeBoundaryIdx}
                      barRef={barRef}
                      boundaries={boundaries}
                      components={components}
                      editingAssetId={editingAssetId}
                      expectedTotalBps={TOTAL_WEIGHT_BPS}
                      note="Select tokens and adjust weights (must be 100% total). Use AUTO ADJUST to return to 100% if needed."
                      onAutoAdjust={() => {
                        setComponentsTouched(true)
                        autoAdjustToTotal()
                      }}
                      onBoundaryPointerDown={(boundaryIdx, e) => {
                        setComponentsTouched(true)
                        onBoundaryPointerDown(boundaryIdx, e)
                      }}
                      onBoundaryPointerMove={onBoundaryPointerMove}
                      onBoundaryPointerUpOrCancel={onBoundaryPointerUpOrCancel}
                      onWeightBlur={onWeightBlur}
                      onWeightChange={(assetId, idx, raw) => {
                        setComponentsTouched(true)
                        onWeightChange(assetId, idx, raw)
                      }}
                      onWeightFocus={(assetId, weightBps) => {
                        setComponentsTouched(true)
                        onWeightFocus(assetId, weightBps)
                      }}
                      rowActions={(c) => (
                        <button
                          type="button"
                          className="t-btn"
                          onClick={() => {
                            setComponentsTouched(true)
                            replaceComponents(
                              components.filter((x) => x.assetId !== c.assetId),
                            )
                          }}
                          aria-label={`Remove ${c.token?.symbol ?? c.assetId}`}
                        >
                          x
                        </button>
                      )}
                      totalBps={totalBps}
                      weightDrafts={weightDrafts}
                    />
                  </div>
                ) : (
                  <div className="mt-3 text-t10 text-muted">
                    Select a token above to add it.
                  </div>
                )}

                {componentsTouched && componentsError ? (
                  <div className="mt-3 text-t9 text-red-700">
                    {componentsError.fieldErrors.find(
                      (fieldError) => fieldError.field === 'components',
                    )?.user.message ?? componentsError.message}
                  </div>
                ) : null}
              </div>

              {createMutation.error ? (
                <AppErrorPanel error={createMutation.error} />
              ) : (
                <form.Subscribe selector={(s) => s.errors}>
                  {(errors) => {
                    const formError = firstPresentedError(errors)
                    return formError ? (
                      <AppErrorPanel
                        error={formError.appError}
                        className="text-red-700"
                      />
                    ) : null
                  }}
                </form.Subscribe>
              )}

              <div className="flex items-center justify-end gap-2">
                <button type="button" className="t-btn" onClick={onClose}>
                  Cancel
                </button>
                <form.Subscribe selector={(s) => s.canSubmit}>
                  {(canSubmit) => (
                    <button
                      type="submit"
                      className="t-btn t-btn-primary"
                      disabled={
                        createMutation.isPending ||
                        !canSubmit ||
                        Boolean(componentsError)
                      }
                    >
                      {createMutation.isPending ? 'Creating…' : 'Create'}
                    </button>
                  )}
                </form.Subscribe>
              </div>
            </form>
          </DialogPanel>
        </div>
      </Dialog>
    </>
  )
}
