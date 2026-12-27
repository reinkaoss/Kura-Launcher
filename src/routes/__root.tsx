import { View } from '@prosperokit/react'
import { pageGradient } from '@prosperokit/ui/theme'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRootRoute, Outlet } from '@tanstack/react-router'
import { Sounds } from '@/components/shelf/sounds'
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
  return (
    <QueryClientProvider client={queryClient}>
      <View className="flex-1" style={{ backgroundGradient: pageGradient }}>
        <Outlet />
      </View>
      <Toaster />
      <Sounds />
    </QueryClientProvider>
  )
}
