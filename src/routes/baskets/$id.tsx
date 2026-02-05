import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/baskets/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/buckets/$id', params })
  },
})
