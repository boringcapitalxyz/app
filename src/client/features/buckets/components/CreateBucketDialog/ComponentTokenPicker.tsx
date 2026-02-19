import {
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
} from '@headlessui/react'

import type {
  BucketComponentTokenOption,
  GroupedBucketComponentTokenOption,
} from './types'
import {
  getChainAbbrFromSlug,
  getChainIconSrcFromSlug,
} from '@/client/ui/lib/chainDisplay'
import { Identifier } from '@/client/ui/components/Identifier'

type ComponentTokenPickerProps = {
  addableTokens: Array<BucketComponentTokenOption>
  componentTokenOptions: Array<BucketComponentTokenOption>
  errorMessage?: string
  groupedFilteredAddableTokens: Array<GroupedBucketComponentTokenOption>
  isError: boolean
  isLoading: boolean
  maxComponentsReached: boolean
  onAddPendingToken: () => void
  onSelectToken: (tokenId: string) => void
  onTokenSearchChange: (value: string) => void
  pendingToken: BucketComponentTokenOption | null
  pendingTokenId: string
  tokenSearch: string
}

function pickerStatusLabel({
  errorMessage,
  isError,
  isLoading,
}: {
  errorMessage?: string
  isError: boolean
  isLoading: boolean
}): string {
  if (isLoading) return 'Loading tokens…'
  if (isError) return errorMessage ?? 'Failed to load component tokens'
  return 'Select token'
}

function emptyResultsLabel({
  addableTokens,
  componentTokenOptions,
  errorMessage,
  isError,
  isLoading,
}: {
  addableTokens: Array<BucketComponentTokenOption>
  componentTokenOptions: Array<BucketComponentTokenOption>
  errorMessage?: string
  isError: boolean
  isLoading: boolean
}): string {
  if (isLoading) return 'Loading tokens…'
  if (isError) return errorMessage ?? 'Failed to load component tokens'
  if (addableTokens.length === 0) {
    return componentTokenOptions.length
      ? 'All tokens added'
      : 'No tokens available'
  }
  return 'No matches'
}

function PendingTokenLabel({
  pendingToken,
}: {
  pendingToken: BucketComponentTokenOption | null
}) {
  if (!pendingToken) return null

  const chainAbbr = getChainAbbrFromSlug(pendingToken.blockchain)
  const chainIconSrc = getChainIconSrcFromSlug(pendingToken.blockchain)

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

      <span className="truncate">{pendingToken.symbol}</span>
    </span>
  )
}

function SingleTokenOption({
  row,
}: {
  row: GroupedBucketComponentTokenOption['rows'][number]
}) {
  return (
    <ListboxOption
      key={row.id}
      value={row.id}
      className={({ active }) =>
        [
          'cursor-pointer px-2 py-1 text-t10 z-[100]',
          active ? 'bg-ink text-paper' : 'bg-paper text-ink',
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
                  isHighlighted ? 'border-paper' : 'border-ink',
                ].join(' ')}
              />
            )}
            <div className="min-w-0 truncate">{row.symbol}</div>
          </div>
        )
      }}
    </ListboxOption>
  )
}

function GroupedTokenOption({
  group,
}: {
  group: GroupedBucketComponentTokenOption
}) {
  return (
    <div key={group.tokenKey} className="border-b border-ink last:border-b-0">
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
        <span className="truncate">{group.symbol}</span>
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
              active ? 'bg-ink text-paper' : 'bg-paper text-ink',
            ].join(' ')
          }
        >
          {({ active, selected }) => {
            const isHighlighted = active || selected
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
                      isHighlighted ? 'border-paper' : 'border-ink',
                    ].join(' ')}
                  >
                    {row.chainAbbr}
                  </span>
                )}
                <div className="min-w-0 truncate font-bold">
                  {row.chainAbbr}
                </div>
                {!group.hasMultipleChains && group.rows.length > 1 ? (
                  <Identifier value={row.id} className="truncate text-muted" />
                ) : null}
              </div>
            )
          }}
        </ListboxOption>
      ))}
    </div>
  )
}

export function ComponentTokenPicker({
  addableTokens,
  componentTokenOptions,
  errorMessage,
  groupedFilteredAddableTokens,
  isError,
  isLoading,
  maxComponentsReached,
  onAddPendingToken,
  onSelectToken,
  onTokenSearchChange,
  pendingToken,
  pendingTokenId,
  tokenSearch,
}: ComponentTokenPickerProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <Listbox
          value={pendingTokenId}
          onChange={onSelectToken}
          disabled={
            isLoading || addableTokens.length === 0 || maxComponentsReached
          }
        >
          <div className="relative">
            <ListboxButton
              className="t-select flex w-full items-center justify-between gap-2"
              aria-label="Component token"
            >
              {pendingToken ? (
                <PendingTokenLabel pendingToken={pendingToken} />
              ) : (
                <span className="text-muted">
                  {pickerStatusLabel({ errorMessage, isError, isLoading })}
                </span>
              )}
              <span aria-hidden>▾</span>
            </ListboxButton>

            <ListboxOptions className="absolute z-[100] mt-1 w-full border border-ink bg-paper">
              <div className="border-b border-ink bg-paper p-2">
                <input
                  className="t-input w-full"
                  value={tokenSearch}
                  onChange={(e) => onTokenSearchChange(e.target.value)}
                  placeholder="Search tokens (symbol or id)"
                  autoComplete="off"
                  inputMode="search"
                  autoFocus
                  disabled={isLoading || isError || addableTokens.length === 0}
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
                    if (!group.hasMultipleChains && group.rows.length === 1) {
                      return (
                        <SingleTokenOption
                          key={group.tokenKey}
                          row={group.rows[0]}
                        />
                      )
                    }
                    return (
                      <GroupedTokenOption key={group.tokenKey} group={group} />
                    )
                  })
                ) : (
                  <div className="px-2 py-1 text-t10 text-muted">
                    {emptyResultsLabel({
                      addableTokens,
                      componentTokenOptions,
                      errorMessage,
                      isError,
                      isLoading,
                    })}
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
        disabled={!pendingToken || isLoading || maxComponentsReached}
        onClick={onAddPendingToken}
      >
        Add
      </button>
    </div>
  )
}
