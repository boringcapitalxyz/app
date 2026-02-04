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

import type { BasketComponentTokenId } from '@/shared/domain/basketComponentTokens'

import { useAppAuth } from '@/client/integrations/auth/useAppAuth'
import { useTRPC } from '@/client/integrations/trpc/react'
import { BASKET_COMPONENT_TOKEN_IDS } from '@/shared/domain/basketComponentTokens'
import { getChainIconSrcFromSlug } from '@/shared/domain/chainIcons'

type FormValues = {
  name: string
  description: string
  components: Array<{
    assetId: BasketComponentTokenId | ''
    weightPct: string
  }>
}

const DEFAULT_FORM_VALUES: FormValues = {
  name: '',
  description: '',
  components: [
    {
      assetId: BASKET_COMPONENT_TOKEN_IDS[0],
      weightPct: '100',
    },
  ],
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

function getChainAbbrFromSlug(slug: string) {
  const key = slug.trim().toLowerCase()
  const bySlug: Record<string, string> = {
    near: 'NEAR',
    sol: 'SOL',
    eth: 'ETH',
    base: 'BASE',
    arb: 'ARB',
    op: 'OP',
    bsc: 'BSC',
    pol: 'POL',
    avax: 'AVAX',
    gnosis: 'GNO',
    tron: 'TRON',
    stellar: 'XLM',
    btc: 'BTC',
    doge: 'DOGE',
    xrp: 'XRP',
    zec: 'ZEC',
    aptos: 'APT',
  }
  return bySlug[key] ?? key.toUpperCase()
}

function required(value: string): string | undefined {
  return value.trim() ? undefined : 'Required'
}

function percentToBps(value: string): number | null {
  const v = value.trim()
  if (!v) return null
  const match = v.match(/^(?<int>\d+)(\.(?<dec>\d{1,2}))?$/)
  const groups = match?.groups as { int?: string; dec?: string } | undefined
  if (!groups?.int) return null

  const int = Number.parseInt(groups.int, 10)
  if (!Number.isFinite(int) || int < 0) return null

  const dec = groups.dec ? Number.parseInt(groups.dec, 10) : 0
  if (!Number.isFinite(dec) || dec < 0) return null

  const decDigits = groups.dec?.length ?? 0
  const fracBps = decDigits === 0 ? 0 : decDigits === 1 ? dec * 10 : dec

  const bps = int * 100 + fracBps
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) return null

  return bps
}

function validatePercent(value: string): string | undefined {
  const bps = percentToBps(value)
  if (bps === null) return 'Enter a percent (0 to 100, up to 2 decimals)'
  if (bps <= 0) return 'Must be > 0'
  if (bps > 10_000) return 'Must be <= 100'
  return undefined
}

export function CreateBasketDialog({ openSignal }: { openSignal?: number }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const auth = useAppAuth()

  const listQuery = trpc.baskets.list.queryOptions()

  const [isOpen, setIsOpen] = useState(false)
  const lastOpenSignalRef = useRef<number | null>(null)
  const componentTokensQuery = useQuery({
    ...trpc.baskets.componentTokens.queryOptions(),
    enabled: isOpen,
  })

  const createMutation = useMutation({
    ...trpc.baskets.create.mutationOptions(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: listQuery.queryKey })
      setIsOpen(false)
    },
  })

  const form = useForm({
    defaultValues: DEFAULT_FORM_VALUES,
    validators: {
      onChange: ({ value }) => {
        if (value.components.length === 0) return 'Add at least 1 component'

        const assetIds = value.components
          .map((c) => c.assetId)
          .filter((id): id is BasketComponentTokenId => Boolean(id))
        if (assetIds.length !== value.components.length) {
          return 'Pick a token for each component'
        }

        const unique = new Set(assetIds)
        if (unique.size !== assetIds.length) return 'Duplicate component token'

        const bpsList = value.components.map((c) => percentToBps(c.weightPct))
        if (bpsList.some((bps) => bps === null || bps <= 0)) return undefined

        const totalBps = bpsList.reduce<number>(
          (sum, bps) => sum + (bps ?? 0),
          0,
        )
        if (totalBps !== 10_000) return 'Weights must sum to 100%'

        return undefined
      },
    },
    onSubmit: async ({ value }) => {
      const basketId = slugifyId(value.name)
      if (!basketId) {
        throw new Error('Invalid basket name (cannot derive id).')
      }

      const components = value.components.map((c) => {
        const bps = percentToBps(c.weightPct)
        if (bps === null || bps <= 0) {
          throw new Error('Invalid component weight')
        }
        if (!c.assetId) {
          throw new Error('Missing component token')
        }
        return { assetId: c.assetId, weightBps: bps }
      })

      if (!auth.session) {
        throw new Error('Login required to create a basket.')
      }

      await createMutation.mutateAsync({
        id: basketId,
        name: value.name.trim(),
        description: value.description.trim(),
        components,
      })
    },
  })

  const onClose = () => {
    createMutation.reset()
    form.reset(DEFAULT_FORM_VALUES)
    setIsOpen(false)
  }

  useEffect(() => {
    if (!openSignal) return
    if (openSignal === lastOpenSignalRef.current) return
    lastOpenSignalRef.current = openSignal

    if (!auth.isLoggedIn) return

    createMutation.reset()
    form.reset(DEFAULT_FORM_VALUES)
    setIsOpen(true)
  }, [auth.isLoggedIn, createMutation, form, openSignal])

  const componentTokenOptions = componentTokensQuery.data ?? []
  const componentTokenById = useMemo(() => {
    return new Map(componentTokenOptions.map((t) => [t.id, t] as const))
  }, [componentTokenOptions])
  const groupedComponentTokenOptions = useMemo(() => {
    const byChain = new Map<string, typeof componentTokenOptions>()
    for (const t of componentTokenOptions) {
      const chain = t.blockchain
      const existing = byChain.get(chain)
      if (existing) {
        existing.push(t)
        continue
      }
      byChain.set(chain, [t])
    }

    return Array.from(byChain.entries())
      .map(([chain, tokens]) => {
        const chainAbbr = getChainAbbrFromSlug(chain)
        return {
          chain,
          chainAbbr,
          chainIconSrc: getChainIconSrcFromSlug(chain),
          tokens: tokens
            .slice()
            .sort((a, b) => a.symbol.localeCompare(b.symbol)),
        }
      })
      .sort((a, b) => a.chainAbbr.localeCompare(b.chainAbbr))
  }, [componentTokenOptions])

  return (
    <>
      <Dialog open={isOpen} onClose={onClose} className="relative z-[90]">
        <DialogBackdrop className="fixed inset-0 bg-ink/40" />

        <div className="fixed inset-0 flex w-screen items-end justify-center p-3 sm:items-center">
          <DialogPanel className="w-full max-w-2xl border border-ink bg-paper p-3">
            <div className="flex items-start justify-between gap-3">
              <DialogTitle className="text-t12 font-bold">
                Create basket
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
                        placeholder="My basket"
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

              <form.Field
                name="description"
                validators={{ onChange: ({ value }) => required(value) }}
              >
                {(field) => {
                  const showError =
                    field.state.meta.isTouched && field.state.meta.errors.length
                  return (
                    <label className="block">
                      <div className="text-t9 font-bold uppercase tracking-wide">
                        Description
                      </div>
                      <input
                        className="t-input mt-1 w-full"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="What this basket is for"
                        autoComplete="off"
                        inputMode="text"
                      />
                      {showError ? (
                        <div className="mt-1 text-t9 text-red-700">
                          {firstError(field.state.meta.errors) ??
                            'Invalid description'}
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
                      Pick tokens and weights in percent (%).
                    </div>
                  </div>
                  <button
                    type="button"
                    className="t-btn"
                    onClick={() =>
                      form.pushFieldValue('components', {
                        assetId: '',
                        weightPct: '',
                      })
                    }
                  >
                    Add
                  </button>
                </div>

                <form.Subscribe selector={(s) => s.values.components}>
                  {(rows) => {
                    const bps = rows.map((r) => percentToBps(r.weightPct))
                    const totalBps = bps.reduce<number>(
                      (sum, v) => sum + (v ?? 0),
                      0,
                    )
                    const totalPct = (totalBps / 100).toFixed(2)
                    const isComplete = bps.every((v) => v !== null)

                    return (
                      <>
                        <div className="mt-3 space-y-2">
                          {rows.map((_, idx) => (
                            <div
                              key={idx}
                              className="grid grid-cols-[1fr_110px_auto] gap-2"
                            >
                              <form.Field
                                name={`components[${idx}].assetId`}
                                validators={{
                                  onChange: ({ value }) => required(value),
                                }}
                              >
                                {(field) => {
                                  const showError =
                                    field.state.meta.isTouched &&
                                    field.state.meta.errors.length
                                  return (
                                    <div className="min-w-0">
                                      <Listbox
                                        value={field.state.value}
                                        onChange={(next) =>
                                          field.handleChange(next)
                                        }
                                        disabled={
                                          componentTokensQuery.isLoading ||
                                          componentTokenOptions.length === 0
                                        }
                                      >
                                        <div className="relative">
                                          <ListboxButton
                                            className="t-select flex w-full items-center justify-between gap-2"
                                            onBlur={field.handleBlur}
                                            aria-label={`Component ${idx + 1} token`}
                                          >
                                            {(() => {
                                              const selected =
                                                field.state.value &&
                                                componentTokenById.get(
                                                  field.state.value,
                                                )
                                              if (!selected) {
                                                return (
                                                  <span className="text-muted">
                                                    {componentTokensQuery.isLoading
                                                      ? 'Loading tokens…'
                                                      : 'Select token'}
                                                  </span>
                                                )
                                              }

                                              const chainAbbr =
                                                getChainAbbrFromSlug(
                                                  selected.blockchain,
                                                )
                                              const chainIconSrc =
                                                getChainIconSrcFromSlug(
                                                  selected.blockchain,
                                                )

                                              return (
                                                <span className="flex min-w-0 items-center gap-2">
                                                  {selected.icon ? (
                                                    <img
                                                      src={selected.icon}
                                                      alt=""
                                                      className="h-4 w-4 shrink-0 object-contain"
                                                    />
                                                  ) : (
                                                    <span className="h-4 w-4 shrink-0 border border-ink" />
                                                  )}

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

                                                  <span className="truncate">
                                                    {selected.symbol}
                                                  </span>
                                                </span>
                                              )
                                            })()}
                                            <span aria-hidden>▾</span>
                                          </ListboxButton>

                                          <ListboxOptions className="absolute z-[100] mt-1 max-h-64 w-full overflow-auto border border-ink bg-paper p-1">
                                            {componentTokenOptions.length ? (
                                              groupedComponentTokenOptions.map(
                                                (group) => (
                                                  <div
                                                    key={group.chain}
                                                    className="border-b border-ink last:border-b-0"
                                                  >
                                                    <div className="sticky top-0 z-[101] flex items-center gap-2 border-b border-ink bg-ink/5 px-2 py-1 text-t9 font-bold uppercase tracking-wide text-muted">
                                                      {group.chainIconSrc ? (
                                                        <img
                                                          src={
                                                            group.chainIconSrc
                                                          }
                                                          alt=""
                                                          className="h-4 w-4 shrink-0 object-contain opacity-70"
                                                        />
                                                      ) : (
                                                        <span className="h-4 min-w-6 shrink-0 border border-ink px-1 text-t9 font-bold uppercase tabular-nums">
                                                          {group.chainAbbr}
                                                        </span>
                                                      )}
                                                      <span className="truncate">
                                                        {group.chainAbbr}
                                                      </span>
                                                      <span className="ml-auto shrink-0 tabular-nums text-t9 font-normal">
                                                        {group.tokens.length}
                                                      </span>
                                                    </div>

                                                    {group.tokens.map((t) => (
                                                      <ListboxOption
                                                        key={t.id}
                                                        value={t.id}
                                                        className={({
                                                          active,
                                                        }) =>
                                                          [
                                                            'cursor-pointer px-2 py-1 text-t10',
                                                            active
                                                              ? 'bg-ink text-paper'
                                                              : 'bg-paper text-ink',
                                                          ].join(' ')
                                                        }
                                                      >
                                                        {({
                                                          active,
                                                          selected,
                                                        }) => {
                                                          const isHighlighted =
                                                            active || selected

                                                          return (
                                                            <div className="flex min-w-0 items-center gap-2">
                                                              {t.icon ? (
                                                                <img
                                                                  src={t.icon}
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
                                                                {t.symbol}
                                                              </div>
                                                            </div>
                                                          )
                                                        }}
                                                      </ListboxOption>
                                                    ))}
                                                  </div>
                                                ),
                                              )
                                            ) : (
                                              <div className="px-2 py-1 text-t10 text-muted">
                                                {componentTokensQuery.isError
                                                  ? componentTokensQuery.error
                                                      .message
                                                  : 'No tokens available'}
                                              </div>
                                            )}
                                          </ListboxOptions>
                                        </div>
                                      </Listbox>
                                      {showError ? (
                                        <div className="mt-1 text-t9 text-red-700">
                                          {firstError(
                                            field.state.meta.errors,
                                          ) ?? 'Invalid token'}
                                        </div>
                                      ) : null}
                                    </div>
                                  )
                                }}
                              </form.Field>

                              <form.Field
                                name={`components[${idx}].weightPct`}
                                validators={{
                                  onChange: ({ value }) =>
                                    validatePercent(value),
                                }}
                              >
                                {(field) => {
                                  const showError =
                                    field.state.meta.isTouched &&
                                    field.state.meta.errors.length
                                  return (
                                    <div>
                                      <input
                                        className="t-input w-full tabular-nums"
                                        value={field.state.value}
                                        onBlur={field.handleBlur}
                                        onChange={(e) =>
                                          field.handleChange(
                                            e.target.value.replace(
                                              /[^\d.]/g,
                                              '',
                                            ),
                                          )
                                        }
                                        placeholder="100"
                                        autoComplete="off"
                                        inputMode="decimal"
                                        aria-label={`Component ${idx + 1} weight percent`}
                                      />
                                      {showError ? (
                                        <div className="mt-1 text-t9 text-red-700">
                                          {firstError(
                                            field.state.meta.errors,
                                          ) ?? 'Invalid weight'}
                                        </div>
                                      ) : null}
                                    </div>
                                  )
                                }}
                              </form.Field>

                              <button
                                type="button"
                                className="t-btn"
                                disabled={rows.length <= 1}
                                onClick={() =>
                                  void form.removeFieldValue('components', idx)
                                }
                                aria-label={`Remove component ${idx + 1}`}
                              >
                                Del
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-t9 text-muted">
                          <div className="tabular-nums">
                            Total: {isComplete ? totalPct : '—'}%
                          </div>
                          {isComplete && totalBps !== 10_000 ? (
                            <div className="text-red-700">
                              Required: 100.00% total
                            </div>
                          ) : null}
                        </div>
                      </>
                    )
                  }}
                </form.Subscribe>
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
                      disabled={createMutation.isPending || !canSubmit}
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
