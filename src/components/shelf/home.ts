import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { toast } from '@/components/ui/toast'
import type { Game } from '@/lib/games'
import { useLibrary } from '@/lib/library'
import { sampleStats, useStats } from '@/lib/use-stats'
import { readStats } from '@/server/stats'
import { adopt, type Preferences, type TabId } from './layout'
import { useLayout } from './layout-store'

// Exclude the stock shell shortcuts while retaining installed homebrew apps.
export function useLocalLibrary() {
  const library = useLibrary()
  const games = useMemo(() => library.games.filter((game) => !game.stock), [library.games])
  const { preferences, save, ready } = useLayout()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `save` is new each time
  useEffect(() => {
    if (!ready) return
    const adopted = adopt(preferences, library.games)
    if (adopted !== preferences) save(adopted)
  }, [ready, preferences, library.games])
  return { ...library, games }
}

// UI tabs also include collections and play history, which aren't console systems.
let place: { shelf: TabId; game?: string } | undefined
export const lastPlace = () => place
export function setLastPlace(next: NonNullable<typeof place>) {
  place = next
}

export function useHistory(games: Game[]) {
  const preview = useAppInfo().platform !== 'ps5'
  // Warm the core reader even when the initial tab has no titles.
  useStats(undefined)
  const { data } = useQuery({
    queryKey: ['game-stats'],
    queryFn: () => readStats(),
    enabled: !preview,
  })
  return useMemo(() => {
    const now = Date.now()
    const history: Record<string, number> = {}
    for (const game of games) {
      const when = preview
        ? sampleStats(game, now).lastPlayed
        : game.installed
          ? data?.[game.id]?.lastPlayed
          : undefined
      if (when) history[game.id] = when
    }
    return history
  }, [games, data, preview])
}

export async function createCollection(
  prefs: Preferences,
  save: (next: Preferences) => void,
  game?: Game,
) {
  try {
    const name = (
      await native.ime.open({ title: 'New collection', initial: '', maxLength: 18 })
    )?.trim()
    if (!name) return
    if (prefs.collections.some((c) => c.name.toLowerCase() === name.toLowerCase()))
      return toast('A collection with that name already exists.')
    const id = `collection-${Date.now()}` as const
    save({
      ...prefs,
      collections: [...prefs.collections, { id, name, members: game ? [game.id] : [] }],
    })
    toast(
      game
        ? `Added ${game.title} to ${name}.`
        : `Created ${name}. Add games from Options → Collections.`,
    )
  } catch {
    toast('Could not open the keyboard.')
  }
}
