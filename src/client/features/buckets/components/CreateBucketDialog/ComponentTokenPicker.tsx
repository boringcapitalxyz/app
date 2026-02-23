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

function GroupedTokenOption({
  group,
}: {
  group: GroupedBucketComponentTokenOption
}) {
  const preferredToken = group.preferredToken
  const tokenIcon = group.icon ?? preferredToken.icon

  return (
    <ListboxOption
      key={group.tokenKey}
      value={preferredToken.id}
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
            {tokenIcon ? (
              <img
                src={tokenIcon}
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
            <div className="min-w-0 truncate">{group.symbol}</div>
          </div>
        )
      }}
    </ListboxOption>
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
                  groupedFilteredAddableTokens.map((group) => (
                    <GroupedTokenOption key={group.tokenKey} group={group} />
                  ))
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
