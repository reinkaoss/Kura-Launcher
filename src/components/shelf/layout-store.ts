import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { toast } from '@/components/ui/toast'
import { notSaved, useOverdue } from '@/lib/library'
import { readJson, writeJson } from '@/server/files'
import { defaults, layoutSchema, type Preferences } from './layout'

const path = 'data://home-layout.json'
const key = ['home-layout']
const readLayout = createServerFn().handler(() => readJson(path, layoutSchema, defaults))
const writeLayout = createServerFn({ method: 'POST' })
  .validator(layoutSchema)
  .handler(({ data }) => writeJson(path, data))

export function useLayout() {
  const client = useQueryClient()
  const {
    data: preferences = defaults,
    isSuccess,
    isFetched,
  } = useQuery({
    queryKey: key,
    queryFn: () => readLayout(),
    gcTime: Infinity,
  })
  const { mutate } = useMutation({
    mutationFn: (data: Preferences) => writeLayout({ data }),
    scope: { id: 'home-layout' },
    onError: notSaved,
  })
  /** False when it cannot be saved, which is told on screen. */
  function save(next: Preferences): boolean {
    if (!isSuccess) {
      toast({
        title: 'Your change was not saved',
        description: 'Your tabs and collections could not be read. Open this app again.',
        variant: 'destructive',
      })
      return false
    }
    client.setQueryData(key, next)
    mutate(next)
    return true
  }
  const overdue = useOverdue(isFetched)
  /** `ready`: these are the saved ones, or there is no waiting for them any longer. */
  return { preferences, save, ready: isFetched || overdue }
}
