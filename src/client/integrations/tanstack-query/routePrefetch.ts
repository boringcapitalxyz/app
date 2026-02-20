import type {
  FetchQueryOptions,
  QueryClient,
  QueryKey,
} from '@tanstack/react-query'

function hasSuccessfulCachedValue(
  queryClient: QueryClient,
  queryKey: QueryKey,
): boolean {
  const state = queryClient.getQueryState(queryKey)
  return state?.status === 'success' && state.dataUpdatedAt > 0
}

export async function prefetchQueryCacheFirst<
  TQueryFnData,
  TError,
  TData,
  TQueryKey extends QueryKey,
>(
  queryClient: QueryClient,
  queryOptions: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): Promise<void> {
  if (hasSuccessfulCachedValue(queryClient, queryOptions.queryKey)) {
    void queryClient.prefetchQuery(queryOptions).catch(() => undefined)
    return
  }

  await queryClient.prefetchQuery(queryOptions)
}

export async function fetchQueryCacheFirst<
  TQueryFnData,
  TError,
  TData,
  TQueryKey extends QueryKey,
>(
  queryClient: QueryClient,
  queryOptions: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): Promise<TData> {
  if (hasSuccessfulCachedValue(queryClient, queryOptions.queryKey)) {
    const cached = queryClient.getQueryData<TData>(queryOptions.queryKey)
    if (cached !== undefined) {
      void queryClient.prefetchQuery(queryOptions).catch(() => undefined)
      return cached
    }
  }

  return queryClient.fetchQuery(queryOptions)
}
