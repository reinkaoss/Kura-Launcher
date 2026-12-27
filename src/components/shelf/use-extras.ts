import { useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { Game } from '@/lib/games'
import { readCache } from '@/server/files'
import { fs } from '@/server/gate'
import { extras, gameExtras } from './game-extras'

const readExtras = createServerFn()
  .validator(z.object({ id: z.string(), art: z.string() }))
  .handler(async ({ data }) => {
    const catalogue = await readCache('data://game-details.json', extras, {})
    const entry = gameExtras(data, catalogue)
    const found = await Promise.all(
      entry.screenshots.map((path) => fs.exists({ path }).catch(() => false)),
    )
    return { ...entry, screenshots: entry.screenshots.filter((_, i) => found[i]) }
  })

export function useExtras({ id, art }: Game) {
  const { data } = useQuery({
    queryKey: ['game-details', id, art],
    queryFn: () => readExtras({ data: { id, art } }),
    staleTime: Infinity,
  })
  return data ?? gameExtras({ id, art })
}
