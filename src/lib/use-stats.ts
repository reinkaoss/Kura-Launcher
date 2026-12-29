import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { fetchPlayed, fetchTrophies, readStats } from '@/server/stats'
import type { Game } from './games'
import { useStarting } from './safe-start'
import type { AllStats, Stats } from './stats'
import { isTile } from './systems'

const STATS = ['game-stats']

/** How long after the first look the play times are asked for, so that the shelf opens first. */
const PLAYED_MS = 4000
/** How long a game must stay in focus before its trophies are asked for. */
const TROPHIES_MS = 600

let firstLook: number | undefined
/** What the console was asked since the app was started, and for whom. */
const asked = new Set<string>()

function askOnce(question: string, ask: () => Promise<void>) {
  if (asked.has(question)) return
  asked.add(question)
  ask().catch((e: unknown) => console.warn('stats: nothing was read', e))
}

/**
 * Made up figures to judge the design by where there is no console. Always the
 * same for a title, and like a console's: only PS5 games have trophies.
 */
export function sampleStats({ title, system }: Pick<Game, 'title' | 'system'>, now: number): Stats {
  let seed = 5381
  for (const c of title) seed = ((seed * 33) ^ c.charCodeAt(0)) >>> 0
  const roll = (least: number, most: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return least + Math.floor((seed / 2 ** 32) * (most - least + 1))
  }
  const lastPlayed = now - roll(0, 20) * 86_400_000
  // Many games are played a little, and few a lot.
  const playSeconds = roll(1, 70) * roll(1, 70) * 60
  if (system !== 'ps5') return { playSeconds, lastPlayed }
  const share = Math.min(1, roll(5, 110) / 100)
  const [gold, silver, bronze] = [roll(1, 4), roll(4, 12), roll(15, 35)]
  const earned = {
    platinum: Math.floor(share),
    gold: Math.floor(gold * share ** 3),
    silver: Math.floor(silver * share ** 2),
    bronze: Math.floor(bronze * share),
  }
  return {
    playSeconds,
    lastPlayed,
    trophies: {
      earned: earned.platinum + earned.gold + earned.silver + earned.bronze,
      total: 1 + gold + silver + bronze,
      ...earned,
      totals: { platinum: 1, gold, silver, bronze },
    },
  }
}

/** What is known about any game right now. Nothing more is asked for. */
export function useAllStats(): (game: Game) => Stats | undefined {
  const onConsole = useAppInfo().platform === 'ps5'
  const { data } = useQuery({ queryKey: STATS, queryFn: () => readStats(), enabled: onConsole })
  return (game) => (onConsole ? data?.[game.id] : sampleStats(game, Date.now()))
}

export interface GameStats {
  /** Missing as long as nothing is known about the game. */
  stats?: Stats
  /** The figures are made up, because this is not a console. */
  sample: boolean
}

/**
 * Play time, last played and trophies of the game in focus. What was known last
 * time is there at once; the console is asked for the rest behind the scenes.
 */
export function useStats(game: Game | undefined): GameStats {
  const client = useQueryClient()
  const { platform } = useAppInfo()
  const onConsole = platform === 'ps5'
  const starting = useStarting()
  const { data } = useQuery({ queryKey: STATS, queryFn: () => readStats(), enabled: onConsole })
  // Whoever is signed in; `null` when the console does not say, `undefined` until it did.
  const { data: user } = useQuery({
    queryKey: ['user'],
    queryFn: () =>
      native.custom.shelf.user().then(
        ({ id }) => id,
        () => null,
      ),
    enabled: onConsole,
  })
  // Nobody plays a settings screen.
  const played = game && !isTile(game.system) ? game : undefined
  const titleId = onConsole && played?.installed ? played.id : undefined

  useEffect(() => {
    if (!onConsole || user === undefined || starting) return
    firstLook ??= Date.now()
    const ask = () =>
      askOnce(`play times of ${user}`, async () => {
        client.setQueryData<AllStats>(STATS, await fetchPlayed({ data: { user } }))
      })
    const timer = setTimeout(ask, Math.max(0, firstLook + PLAYED_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [onConsole, user, client, starting])

  useEffect(() => {
    if (!titleId || user === undefined || starting) return
    const ask = () =>
      askOnce(`trophies of ${user} in ${titleId}`, async () => {
        const trophies = await fetchTrophies({ data: { titleId, user } })
        if (!trophies) return
        client.setQueryData<AllStats>(STATS, (old = {}) => ({
          ...old,
          [titleId]: { ...old[titleId], trophies },
        }))
      })
    const timer = setTimeout(ask, TROPHIES_MS)
    return () => clearTimeout(timer)
  }, [titleId, user, client, starting])

  const { title, system } = played ?? {}
  const sample = useMemo(
    () => (!onConsole && title && system ? sampleStats({ title, system }, Date.now()) : undefined),
    [onConsole, title, system],
  )
  if (sample) return { stats: sample, sample: true }
  return { stats: played && data?.[played.id], sample: false }
}
