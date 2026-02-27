import { useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'

import { useTRPC } from '@/client/integrations/trpc/react'

export function useWithdrawPreview() {
  const trpc = useTRPC()

  const previewMutation = useMutation({
    ...trpc.withdraw.preview.mutationOptions(),
  })

  const requestPreview = useCallback(
    async (
      input: Parameters<typeof previewMutation.mutateAsync>[0],
    ): ReturnType<typeof previewMutation.mutateAsync> => {
      return await previewMutation.mutateAsync(input)
    },
    [previewMutation],
  )

  return {
    previewMutation,
    requestPreview,
  }
}
