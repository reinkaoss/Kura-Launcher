import { useAppInfo } from '@prosperokit/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { toast } from '@/components/ui/toast'
import type { Game } from '@/lib/games'
import { useLibrary } from '@/lib/library'
import { sampleStats, useStats } from '@/lib/use-stats'
import { readStats } from '@/server/stats'
import { askText } from './keyboard'
import { adopt, type Filter, type Preferences, type TabId } from './layout'
import { useLayout } from './layout-store'

export function useLocalLibrary() {
  const library = useLibrary()
  const { preferences, save, ready } = useLayout()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `save` is new each time
  useEffect(() => {
    if (!ready) return
    const adopted = adopt(preferences, library.games)
    if (adopted !== preferences) save(adopted)
  }, [ready, preferences, library.games])
  return library
}

// UI tabs also include collections and play history, which aren't console systems.
let place: { shelf: TabId; game?: string } | undefined
export const lastPlace = () => place
export function setLastPlace(next: NonNullable<typeof place>) {
  place = next
}

/** The game that was in focus on each tab, to be found again when it is opened again. */
export const spots: Partial<Record<TabId, string>> = {}

/** When the messages were last looked at. */
export const seen = { at: 0 }

/** What each tab was narrowed down to, for as long as the app is open. */
export const filters: Partial<Record<TabId, Filter>> = {}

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

/** Asks for a name. The new collection's id, or nothing when there is none. */
export async function createCollection(
  prefs: Preferences,
  save: (next: Preferences) => boolean,
  game?: Game,
): Promise<TabId | undefined> {
  const name = (await askText({ title: 'New collection', initial: '', maxLength: 18 }))?.trim()
  if (!name) return
  if (prefs.collections.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    toast(`You already have a collection called ${name}.`)
    return
  }
  const id = `collection-${Date.now()}` as const
  const saved = save({
    ...prefs,
    collections: [...prefs.collections, { id, name, members: game ? [game.id] : [] }],
  })
  if (!saved) return
  toast(
    game
      ? `${game.title} is now in ${name}.`
      : {
          title: `${name} is ready`,
          description: 'To add a game, press Options on it and choose Collections.',
        },
  )
  return id
}
