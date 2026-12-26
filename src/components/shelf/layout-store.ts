import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { toast } from '@/components/ui/toast'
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
  const { data: preferences = defaults, isSuccess } = useQuery({
    queryKey: key,
    queryFn: () => readLayout(),
    gcTime: Infinity,
  })
  const { mutate } = useMutation({
    mutationFn: (data: Preferences) => writeLayout({ data }),
    scope: { id: 'home-layout' },
    onError: (error) =>
      toast({ title: 'Layout not saved', description: error.message, variant: 'destructive' }),
  })
  function save(next: Preferences) {
    if (!isSuccess) return toast('Layout preferences are still unavailable.')
    client.setQueryData(key, next)
    mutate(next)
  }
  return { preferences, save }
}
