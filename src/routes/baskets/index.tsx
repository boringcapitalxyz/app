import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/baskets/')({
  beforeLoad: () => {
    throw redirect({ to: '/buckets' })
  },
})
