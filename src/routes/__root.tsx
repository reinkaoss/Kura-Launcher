import { useBackHandler, View } from '@prosperokit/react'
import { pageGradient } from '@prosperokit/ui/theme'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, Outlet, useRouter } from '@tanstack/react-router'
import { Toaster } from '@/components/ui/toast'

const queryClient = new QueryClient({
  defaultOptions: {
    // Everything here is on the console or asked for once.
    queries: { networkMode: 'always', retry: false, staleTime: Number.POSITIVE_INFINITY },
    mutations: { networkMode: 'always' },
  },
})

export const Route = createRootRoute({ component: RootLayout })

function RootLayout() {
  const router = useRouter()

  useBackHandler(() => {
    if (router.history.canGoBack()) router.history.back()
  })

  return (
    <QueryClientProvider client={queryClient}>
      <View className="flex-1" style={{ backgroundGradient: pageGradient }}>
        <Outlet />
      </View>
      <Toaster />
    </QueryClientProvider>
  )
}
