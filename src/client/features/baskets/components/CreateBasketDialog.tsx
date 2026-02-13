import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
} from '@headlessui/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from '@tanstack/react-form'
import { useEffect, useMemo, useRef, useState } from 'react'

import { BasketWeightsEditor } from './BasketWeightsEditor'
import { TOTAL_WEIGHT_BPS, normalizeComponentsToTotal } from './basketWeights'
import { useBasketWeightsEditor } from './useBasketWeightsEditor'
import type { Basket } from '@/shared/domain/types'
import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'

type FormValues = {
  name: string
}

const DEFAULT_FORM_VALUES: FormValues = {
  name: '',
}

function errorToString(err: unknown): string {
  if (typeof err === 'string') return err
  if (err instanceof Error) return err.message
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function firstError(errors: Array<unknown> | undefined): string | null {
  if (!errors?.length) return null
  const e = errors.find(Boolean)
  return e ? errorToString(e) : null
}

function slugifyId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 64)
}

function required(value: string): string | undefined {
  return value.trim() ? undefined : 'Required'
}

export function CreateBasketDialog({ openSignal }: { openSignal?: number }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const auth = useAppAuth()

  const listQuery = trpc.baskets.list.queryOptions()
  const previousListRef = useRef<Array<Basket> | undefined>(undefined)

  const [isOpen, setIsOpen] = useState(false)
  const lastOpenSignalRef = useRef<number | null>(null)
  const componentTokensQuery = useQuery({
    ...trpc.baskets.componentTokens.queryOptions(),
    enabled: isOpen,
  })

  const weights = useBasketWeightsEditor({ initialComponents: [] })
  const {
    activeBoundaryIdx,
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

  const [pendingTokenId, setPendingTokenId] = useState('')
  const [tokenSearch, setTokenSearch] = useState('')
  const [componentsTouched, setComponentsTouched] = useState(false)
  const componentsRef = useRef(components)

  useEffect(() => {
    componentsRef.current = components
  }, [components])

  const createMutation = useMutation({
    ...trpc.baskets.create.mutationOptions(),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: listQuery.queryKey })

      previousListRef.current = queryClient.getQueryData<Array<Basket>>(
        listQuery.queryKey,
      )

      const optimisticBasket: Basket = {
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
        const list = (Array.isArray(old) ? old : []) as Array<Basket>
        if (list.some((b) => b.id === optimisticBasket.id)) return list
        return [optimisticBasket, ...list]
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
        const list = (Array.isArray(old) ? old : []) as Array<Basket>
        const idx = list.findIndex((b) => b.id === input.id)
        if (idx === -1) return [created, ...list]

        const next = [...list]
        next[idx] = created
        return next
      })

      await queryClient.invalidateQueries({ queryKey: listQuery.queryKey })
      setIsOpen(false)
      previousListRef.current = undefined
    },
  })

  const form = useForm({
    defaultValues: DEFAULT_FORM_VALUES,
    onSubmit: async ({ value }) => {
      const basketId = slugifyId(value.name)
      if (!basketId) {
        throw new Error('Invalid bucket name (cannot derive id).')
      }

      const currentComponents = componentsRef.current
      if (currentComponents.length === 0) {
        throw new Error('Add at least 1 component token.')
      }
      if (currentComponents.length > 32) {
        throw new Error('Too many components (max 32).')
      }

      const uniqueComponents = new Set(currentComponents.map((c) => c.assetId))
      if (uniqueComponents.size !== currentComponents.length) {
        throw new Error('Duplicate component token.')
      }

      const totalWeightBps = currentComponents.reduce(
        (sum, c) => sum + c.weightBps,
        0,
      )
      if (totalWeightBps !== TOTAL_WEIGHT_BPS) {
        throw new Error('Weights must sum to 100%.')
      }

      if (!auth.session) {
        throw new Error('Login required to create a bucket.')
      }

      await createMutation.mutateAsync({
        id: basketId,
        name: value.name.trim(),
        components: currentComponents.map((c) => ({
          assetId: c.assetId,
          weightBps: c.weightBps,
        })),
      })
    },
  })

  const onClose = () => {
    createMutation.reset()
    form.reset(DEFAULT_FORM_VALUES)
    replaceComponents([])
    setPendingTokenId('')
    setTokenSearch('')
    setComponentsTouched(false)
    setIsOpen(false)
  }

  useEffect(() => {
    if (!openSignal) return
    if (openSignal === lastOpenSignalRef.current) return
    lastOpenSignalRef.current = openSignal

    if (!auth.isLoggedIn) return

    createMutation.reset()
    form.reset(DEFAULT_FORM_VALUES)
    replaceComponents([])
    setPendingTokenId('')
    setTokenSearch('')
    setComponentsTouched(false)
    setIsOpen(true)
  }, [auth.isLoggedIn, createMutation, form, openSignal, replaceComponents])

  const componentTokenOptions = componentTokensQuery.data ?? []
  const componentTokenById = useMemo(() => {
    return new Map(componentTokenOptions.map((t) => [t.id, t] as const))
  }, [componentTokenOptions])

  const addableTokens = useMemo(() => {
    const selected = new Set(components.map((c) => c.assetId))
    return componentTokenOptions.filter((t) => !selected.has(t.id))
  }, [componentTokenOptions, components])

  const filteredAddableTokens = useMemo(() => {
    const q = tokenSearch.trim().toLowerCase()
    if (!q) return addableTokens
    return addableTokens.filter((t) => {
      const symbol = t.symbol.toLowerCase()
      const id = t.id.toLowerCase()
      return symbol.includes(q) || id.includes(q)
    })
  }, [addableTokens, tokenSearch])

  const groupedFilteredAddableTokens = useMemo(() => {
    const byToken = new Map<string, typeof addableTokens>()
    for (const t of filteredAddableTokens) {
      const tokenKey = t.symbol.trim().toUpperCase() || t.id
      const existing = byToken.get(tokenKey)
      if (existing) {
        existing.push(t)
        continue
      }
      byToken.set(tokenKey, [t])
    }

    return Array.from(byToken.entries())
      .map(([tokenKey, tokens]) => {
        const sortedTokens = tokens.slice().sort((a, b) => {
          const byChain = getChainAbbrFromSlug(a.blockchain).localeCompare(
            getChainAbbrFromSlug(b.blockchain),
          )
          if (byChain !== 0) return byChain
          return a.id.localeCompare(b.id)
        })
        const hasMultipleChains =
          new Set(sortedTokens.map((t) => t.blockchain)).size > 1
        const displayToken =
          sortedTokens.find((t) => Boolean(t.icon)) ?? sortedTokens[0]
        return {
          tokenKey,
          symbol: displayToken.symbol || tokenKey,
          icon: displayToken.icon,
          hasMultipleChains,
          rows: sortedTokens.map((token) => ({
            ...token,
            chainAbbr: getChainAbbrFromSlug(token.blockchain),
            chainIconSrc: getChainIconSrcFromSlug(token.blockchain),
          })),
        }
      })
      .sort((a, b) => a.symbol.localeCompare(b.symbol))
  }, [filteredAddableTokens])

  useEffect(() => {
    if (!isOpen) return

    if (!filteredAddableTokens.length) {
      if (pendingTokenId) setPendingTokenId('')
      return
    }

    const addableIds = new Set(filteredAddableTokens.map((t) => t.id))
    if (pendingTokenId && addableIds.has(pendingTokenId)) return

    setPendingTokenId(filteredAddableTokens[0].id)
  }, [filteredAddableTokens, isOpen, pendingTokenId])

  const pendingToken = pendingTokenId
    ? (componentTokenById.get(pendingTokenId) ?? null)
    : null

  const addComponentToken = (tokenId: string) => {
    const token = componentTokenById.get(tokenId)
    if (!token) return

    const currentComponents = components
    if (currentComponents.some((c) => c.assetId === token.id)) return
    if (currentComponents.length >= 32) return

    setComponentsTouched(true)

    const nextWeightBps =
      currentComponents.length === 0
        ? TOTAL_WEIGHT_BPS
        : Math.round(TOTAL_WEIGHT_BPS / (currentComponents.length + 1))
    const remaining = TOTAL_WEIGHT_BPS - nextWeightBps
    const normalized = normalizeComponentsToTotal(currentComponents, remaining)

    replaceComponents([
      ...normalized,
      {
        assetId: token.id,
        weightBps: nextWeightBps,
        token: { symbol: token.symbol, icon: token.icon },
      },
    ])
  }

  const componentsError = useMemo(() => {
    if (components.length === 0) return 'Add at least 1 component token.'
    if (components.length > 32) return 'Too many components (max 32).'
    if (totalBps !== TOTAL_WEIGHT_BPS) return 'Weights must sum to 100%.'
    const unique = new Set(components.map((c) => c.assetId))
    if (unique.size !== components.length) return 'Duplicate component token.'
    return null
  }, [components, totalBps])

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
                  const showError =
                    field.state.meta.isTouched && field.state.meta.errors.length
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
                      {showError ? (
                        <div className="mt-1 text-t9 text-red-700">
                          {firstError(field.state.meta.errors) ??
                            'Invalid name'}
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

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Listbox
                      value={pendingTokenId}
                      onChange={(next) => {
                        setPendingTokenId(next)
                        addComponentToken(next)
                      }}
                      disabled={
                        componentTokensQuery.isLoading ||
                        addableTokens.length === 0 ||
                        components.length >= 32
                      }
                    >
                      <div className="relative">
                        <ListboxButton
                          className="t-select flex w-full items-center justify-between gap-2"
                          aria-label="Component token"
                        >
                          {(() => {
                            if (pendingToken) {
                              const chainAbbr = getChainAbbrFromSlug(
                                pendingToken.blockchain,
                              )
                              const chainIconSrc = getChainIconSrcFromSlug(
                                pendingToken.blockchain,
                              )

                              return (
                                <span className="flex min-w-0 items-center gap-2">
                                  {chainIconSrc ? (
                                    <img
                                      src={chainIconSrc}
                                      alt=""
                                      className="h-4 w-4 shrink-0 object-contain"
                                    />
                                  ) : (
                                    <span className="h-4 min-w-6 shrink-0 border border-ink px-1 text-t9 font-bold uppercase tabular-nums">
                                      {chainAbbr}
                                    </span>
                                  )}

                                  {pendingToken.icon ? (
                                    <img
                                      src={pendingToken.icon}
                                      alt=""
                                      className="h-4 w-4 shrink-0 object-contain"
                                    />
                                  ) : (
                                    <span className="h-4 w-4 shrink-0 border border-ink" />
                                  )}

                                  <span className="truncate">
                                    {pendingToken.symbol}
                                  </span>
                                </span>
                              )
                            }

                            return (
                              <span className="text-muted">
                                {componentTokensQuery.isLoading
                                  ? 'Loading tokens…'
                                  : componentTokensQuery.isError
                                    ? componentTokensQuery.error.message
                                    : 'Select token'}
                              </span>
                            )
                          })()}
                          <span aria-hidden>▾</span>
                        </ListboxButton>

                        <ListboxOptions className="absolute z-[100] mt-1 w-full border border-ink bg-paper">
                          <div className="border-b border-ink bg-paper p-2">
                            <input
                              className="t-input w-full"
                              value={tokenSearch}
                              onChange={(e) => setTokenSearch(e.target.value)}
                              placeholder="Search tokens (symbol or id)"
                              autoComplete="off"
                              inputMode="search"
                              autoFocus
                              disabled={
                                componentTokensQuery.isLoading ||
                                componentTokensQuery.isError ||
                                addableTokens.length === 0
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.preventDefault()
                                if (e.key === 'Escape') return
                                e.stopPropagation()
                              }}
                            />
                          </div>

                          <div className="max-h-64 overflow-auto">
                            {groupedFilteredAddableTokens.length ? (
                              groupedFilteredAddableTokens.map((group) => {
                                if (
                                  !group.hasMultipleChains &&
                                  group.rows.length === 1
                                ) {
                                  const row = group.rows[0]
                                  return (
                                    <ListboxOption
                                      key={row.id}
                                      value={row.id}
                                      className={({ active }) =>
                                        [
                                          'cursor-pointer px-2 py-1 text-t10 z-[100]',
                                          active
                                            ? 'bg-ink text-paper'
                                            : 'bg-paper text-ink',
                                        ].join(' ')
                                      }
                                    >
                                      {({ active, selected }) => {
                                        const isHighlighted = active || selected
                                        return (
                                          <div className="flex min-w-0 items-center gap-2">
                                            {row.icon ? (
                                              <img
                                                src={row.icon}
                                                alt=""
                                                className="h-4 w-4 shrink-0 object-contain"
                                              />
                                            ) : (
                                              <span
                                                className={[
                                                  'h-4 w-4 shrink-0 border',
                                                  isHighlighted
                                                    ? 'border-paper'
                                                    : 'border-ink',
                                                ].join(' ')}
                                              />
                                            )}
                                            <div className="min-w-0 truncate">
                                              {row.symbol}
                                            </div>
                                          </div>
                                        )
                                      }}
                                    </ListboxOption>
                                  )
                                }

                                return (
                                  <div
                                    key={group.tokenKey}
                                    className="border-b border-ink last:border-b-0"
                                  >
                                    <div className="sticky top-0 z-[101] flex items-center gap-2 border-b border-ink bg-paper px-2 py-1 text-t9 font-bold uppercase tracking-wide text-muted">
                                      {group.icon ? (
                                        <img
                                          src={group.icon}
                                          alt=""
                                          className="h-4 w-4 shrink-0 object-contain"
                                        />
                                      ) : (
                                        <span className="h-4 w-4 shrink-0 border border-ink" />
                                      )}
                                      <span className="truncate">
                                        {group.symbol}
                                      </span>
                                      <span className="ml-auto shrink-0 tabular-nums text-t9 font-normal">
                                        {group.rows.length}
                                      </span>
                                    </div>

                                    {group.rows.map((row) => (
                                      <ListboxOption
                                        key={row.id}
                                        value={row.id}
                                        className={({ active }) =>
                                          [
                                            'pl-7 cursor-pointer px-2 py-1 text-t10 z-[100]',
                                            active
                                              ? 'bg-ink text-paper'
                                              : 'bg-paper text-ink',
                                          ].join(' ')
                                        }
                                      >
                                        {({ active, selected }) => {
                                          const isHighlighted =
                                            active || selected
                                          return (
                                            <div className="flex min-w-0 items-center gap-2">
                                              {row.chainIconSrc ? (
                                                <img
                                                  src={row.chainIconSrc}
                                                  alt=""
                                                  className="h-4 w-4 shrink-0 object-contain opacity-70"
                                                />
                                              ) : (
                                                <span
                                                  className={[
                                                    'h-4 min-w-6 shrink-0 border px-1 text-t9 font-bold uppercase tabular-nums',
                                                    isHighlighted
                                                      ? 'border-paper'
                                                      : 'border-ink',
                                                  ].join(' ')}
                                                >
                                                  {row.chainAbbr}
                                                </span>
                                              )}
                                              <div className="min-w-0 truncate font-bold">
                                                {row.chainAbbr}
                                              </div>
                                              {!group.hasMultipleChains &&
                                              group.rows.length > 1 ? (
                                                <div className="min-w-0 truncate text-muted">
                                                  {row.id}
                                                </div>
                                              ) : null}
                                            </div>
                                          )
                                        }}
                                      </ListboxOption>
                                    ))}
                                  </div>
                                )
                              })
                            ) : (
                              <div className="px-2 py-1 text-t10 text-muted">
                                {componentTokensQuery.isLoading
                                  ? 'Loading tokens…'
                                  : componentTokensQuery.isError
                                    ? componentTokensQuery.error.message
                                    : addableTokens.length === 0
                                      ? componentTokenOptions.length
                                        ? 'All tokens added'
                                        : 'No tokens available'
                                      : 'No matches'}
                              </div>
                            )}
                          </div>
                        </ListboxOptions>
                      </div>
                    </Listbox>
                  </div>

                  <button
                    type="button"
                    className="t-btn"
                    disabled={
                      !pendingToken ||
                      componentTokensQuery.isLoading ||
                      components.length >= 32
                    }
                    onClick={() => {
                      if (!pendingToken) return
                      addComponentToken(pendingToken.id)
                    }}
                  >
                    Add
                  </button>
                </div>

                {components.length ? (
                  <div className="mt-3">
                    <BasketWeightsEditor
                      activeBoundaryIdx={activeBoundaryIdx}
                      barRef={barRef}
                      boundaries={boundaries}
                      components={components}
                      editingAssetId={editingAssetId}
                      expectedTotalBps={TOTAL_WEIGHT_BPS}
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
                    {componentsError}
                  </div>
                ) : null}
              </div>

              {createMutation.error ? (
                <div className="t-panel text-red-700">
                  {createMutation.error.message}
                </div>
              ) : (
                <form.Subscribe selector={(s) => s.errors}>
                  {(errors) =>
                    errors.length ? (
                      <div className="t-panel text-red-700">
                        {firstError(errors) ?? 'Invalid form'}
                      </div>
                    ) : null
                  }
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
