import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from '@/components/ui/toast'
import { fetchIcons, fetchInstalled } from '@/server/console'
import { fetchHero, fetchScan } from '@/server/covers'
import { fetchFacts } from '@/server/facts'
import { fetchLogo } from '@/server/logos'
import { fetchScene } from '@/server/scenes'
import { writeEdits, writeSettings } from '@/server/settings'
import { readShelf, type Shelf } from '@/server/shelf'
import { findArt, LISTED } from './collection'
import { FACT_RULES } from './facts'
import { buildGames, type Edit, type Edits, type Game, mergeEdit } from './games'
import { isSettled } from './heroes'
import { lookNow, useLookUps } from './look-ups'
import { startMarked, startProven, useStarting } from './safe-start'
import { defaultSettings, type Settings } from './settings'
import { SYSTEM_LOGOS } from './system-logos'
import { isTile, type SystemId } from './systems'

/** Read once: from then on this copy is the newest, and the files follow it. */
const SHELF = queryOptions({
  queryKey: ['shelf'],
  queryFn: () => readShelf(),
  gcTime: Number.POSITIVE_INFINITY,
})

/** How long the shelf may take to open before it does so with what there is. */
const PATIENCE_MS = 3000

/**
 * Until the saved settings are known, neither 3D cases nor sounds may be started: they may be
 * switched off because they kept stopping the app.
 */
const UNKNOWN: Settings = { ...defaultSettings, cases3d: false, effects: false, music: false }

function change(client: QueryClient, next: (shelf: Shelf) => Partial<Shelf>) {
  client.setQueryData(SHELF.queryKey, (old) => old && { ...old, ...next(old) })
}

/** What is saved. Waits for it to be read, so that nothing is written over unseen. */
async function saved(client: QueryClient): Promise<Shelf> {
  return client.getQueryData(SHELF.queryKey) ?? (await client.ensureQueryData(SHELF))
}

/** True once `done` has taken too long. */
export function useOverdue(done: boolean): boolean {
  const [overdue, setOverdue] = useState(false)
  useEffect(() => {
    if (done) return
    const timer = setTimeout(() => setOverdue(true), PATIENCE_MS)
    return () => clearTimeout(timer)
  }, [done])
  return overdue
}

export function notSaved(error: Error) {
  console.error('save:', error)
  toast({
    title: 'Your change was not saved',
    description: 'Try again. The space that the console gives this app may be full.',
    variant: 'destructive',
  })
}

/** Whether artwork may be looked for. */
export function useOnline(): boolean {
  const { data } = useQuery(SHELF)
  return data?.settings.onlineArt === true
}

export function useSettings() {
  const client = useQueryClient()
  const { data, isFetched } = useQuery(SHELF)
  const overdue = useOverdue(isFetched)
  const { mutateAsync } = useMutation({
    // Others may have changed something while this one waited for its turn: all of it is written.
    mutationFn: async ({ onlineArt }: Partial<Settings>) => {
      const { settings } = await saved(client)
      const next = onlineArt === undefined ? settings : { ...settings, onlineArt }
      await writeSettings({ data: next })
      // The server goes by the file, so look-ups may start only now that it says so.
      if (onlineArt === undefined) return
      change(client, (old) => ({ settings: { ...old.settings, onlineArt } }))
    },
    scope: { id: 'settings' },
    onError: notSaved,
  })
  const update = useCallback(
    /** Whether it is saved. When it could not be, that is told on screen. */
    async (patch: Partial<Settings>): Promise<boolean> => {
      if (!client.getQueryData(SHELF.queryKey)) {
        const error = await saved(client).then(
          () => null,
          (e: Error) => e,
        )
        if (error) {
          notSaved(error)
          return false
        }
      }
      change(client, ({ settings, heroes }) => ({
        // Artwork is not switched on before that is saved: see above.
        settings: {
          ...settings,
          ...patch,
          onlineArt: settings.onlineArt && patch.onlineArt !== false,
          // Whoever has used the switch need not be asked any more.
          artTold: settings.artTold || patch.artTold === true || patch.onlineArt !== undefined,
        },
        // Another key may find what the last one could not.
        ...('steamGridDbKey' in patch && {
          heroes: Object.fromEntries(
            Object.entries(heroes).map(([name, hero]) => [name, { ...hero, keyed: false }]),
          ),
        }),
      }))
      return mutateAsync(patch).then(
        () => true,
        () => false,
      )
    },
    [client, mutateAsync],
  )
  /** What is saved now, read first if need be: a page only has what it was drawn with. */
  const read = useCallback(async () => (await saved(client)).settings, [client])
  return { settings: data?.settings ?? UNKNOWN, ready: isFetched || overdue, update, read }
}

const CONSOLE = ['console', 'games']

/**
 * How long after each time without an answer the console is asked again, in seconds. After
 * the jailbreak ShadowMountPlus does not answer before it has looked for all games once.
 */
const AGAIN = [5, 10, 20, 30, 60, 60, 60, 60]

/**
 * Asks the console what is installed when the shelf is open: it may take seconds. Until it
 * has named a game it is asked again a few times, unseen. `ask` begins anew, for all to see.
 */
function useConsole() {
  const client = useQueryClient()
  const { data: shelf } = useQuery(SHELF)
  const { data, isFetched, isFetching } = useQuery({
    queryKey: CONSOLE,
    enabled: shelf !== undefined,
    gcTime: Number.POSITIVE_INFINITY,
    refetchInterval: ({ state: { data, dataUpdateCount } }) =>
      data !== undefined && data !== 'console' && (AGAIN[dataUpdateCount - 1] ?? 0) * 1000,
    queryFn: async () => {
      // The answer may take seconds, and the start of the 3D shelf is marked in the same
      // queue. With a list from last time there is no hurry.
      await (shelf?.installed.length ? startProven() : startMarked())
      const look = () => fetchInstalled().catch(() => null)
      // Later ones wait in line, so that nothing that is being saved waits for two of them.
      const first = !client.getQueryState(CONSOLE)?.dataUpdateCount
      const installed = await (first ? look() : lookNow(client, look))
      if (installed?.length) {
        change(client, () => ({ installed }))
        return 'console'
      }
      if (installed) return 'none'
      return (await saved(client)).installed.length ? 'saved' : 'nowhere'
    },
  })
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!isFetching) setSeen(false)
  }, [isFetching])
  const ask = useCallback(() => {
    // One that is under way cannot be stopped, and the next would only have to wait for it.
    if (client.isFetching({ queryKey: CONSOLE })) setSeen(true)
    else void client.resetQueries({ queryKey: CONSOLE })
  }, [client])
  return { from: data, asked: isFetched, asking: isFetching && (seen || !isFetched), ask }
}

/** The games on the shelf, and the one way to change them. */
export function useLibrary() {
  const client = useQueryClient()
  const { settings, update } = useSettings()
  const { showCollection, showHidden } = settings
  const { data: shelf, isFetched } = useQuery(SHELF)
  const { from, asked, asking, ask } = useConsole()
  // With no list from last time, the console's answer is worth a short wait.
  const complete = isFetched && (asked || !shelf || shelf.installed.length > 0)
  const overdue = useOverdue(complete)
  const ready = complete || overdue

  const { installed, edits, found, heroes, facts, outdated } = shelf ?? {}
  const sources = useMemo(
    () => ({
      installed: installed ?? [],
      listed: LISTED,
      edits: edits ?? {},
      art: findArt,
      found,
      heroes,
      facts,
    }),
    [installed, edits, found, heroes, facts],
  )
  const games = useMemo(
    () =>
      ready
        ? buildGames(sources).filter(
            (g) => (showCollection || g.installed) && (showHidden || !g.hidden),
          )
        : [],
    [ready, sources, showCollection, showHidden],
  )

  const { mutate } = useMutation({
    mutationFn: (next: Edits) => writeEdits({ data: next }),
    scope: { id: 'edits' },
    onError: notSaved,
  })
  const edit = useCallback(
    (game: Game, patch: Edit) => {
      const apply = () => {
        const shelf = client.getQueryData(SHELF.queryKey)
        if (!shelf) return false
        const next = mergeEdit(shelf.edits, game, patch)
        change(client, () => ({ edits: next }))
        mutate(next)
        return true
      }
      if (!apply()) saved(client).then(apply, notSaved)
    },
    [client, mutate],
  )

  /** The same game as if it were from another system; nothing is saved. */
  const preview = useCallback(
    (game: Game, id: SystemId): Game =>
      buildGames({
        ...sources,
        // Only this one is wanted, and it is asked for at every step through the list.
        installed: sources.installed.filter((g) => g.titleId === game.id),
        listed: game.installed ? [] : sources.listed,
        edits: mergeEdit(sources.edits, game, { system: id }),
      }).find((g) => g.id === game.id) ?? game,
    [sources],
  )

  const online = useOnline()
  const starting = useStarting()
  const { lookUps, ended } = useLookUps(client, 'covers')
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ended` is when the next may start
  useEffect(() => {
    if (!online || !asked || starting || !found || !outdated) return
    // First what a game is: that decides which cover to look for.
    const isUnknown = (g: Game) => g.ask !== undefined && lookUps.mayAsk(`about ${g.ask.name}`)
    const next = games.find(
      (g) =>
        isUnknown(g) ||
        (g.scan &&
          (found[g.art] === undefined || outdated.includes(g.art)) &&
          lookUps.mayAsk(g.art)),
    )
    if (!next) return
    if (next.ask && isUnknown(next)) {
      const { name, system, title } = next.ask
      lookUps.run(`about ${name}`, async () => {
        const fact = await fetchFacts({ data: { system, title } })
        // Asked just now, so never again before the app is started anew.
        const now = { ...fact, rules: FACT_RULES }
        change(client, ({ facts }) => ({ facts: { ...facts, [name]: now } }))
      })
      return
    }
    const { art: name, system, title } = next
    lookUps.run(name, async () => {
      const file = await fetchScan({ data: { system, title } })
      change(client, (old) => ({
        found: { ...old.found, [name]: file },
        outdated: old.outdated.filter((n) => n !== name),
      }))
    })
  }, [online, asked, starting, games, found, outdated, client, lookUps, ended])

  const icons = useLookUps(client, 'icons')
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ended` is when the next may start
  useEffect(() => {
    if (from !== 'console') return
    // Only for want of anything better.
    const [first, ...others] = games
      .filter((g) => g.installed && !g.icon && !g.cover && !g.chosen && icons.lookUps.mayAsk(g.id))
      .map((g) => g.id)
    if (!first) return
    // As many as it can get in a moment: the whole shelf is made anew each time.
    icons.lookUps.run(first, async () => {
      const got = await fetchIcons({ data: { titleIds: [first, ...others] } })
      for (const id of [first, ...Object.keys(got)]) icons.lookUps.forget(id)
      if (!Object.values(got).some(Boolean)) return
      change(client, (old) => ({
        installed: old.installed.map((g) => {
          const icon = got[g.titleId]
          return icon ? { ...g, icon } : g
        }),
      }))
    })
  }, [from, games, client, icons.lookUps, icons.ended])

  useSystemLogos(games, online && asked && !starting)

  return { games, ready, from, asking, askAgain: ask, settings, update, edit, preview }
}

/** Between two console logos, and after one too many: Wikimedia counts them. */
const LOGO_PAUSE_MS = 4000
const LOGO_REST_MS = 30_000
/** So often it may say that it is busy before it is left alone for this session. */
const MOST_RESTS = 8
let rests = 0

/** Looks for the logo of every console that has a game on the shelf, one after the other. */
function useSystemLogos(games: Game[], may: boolean) {
  const client = useQueryClient()
  const { data } = useQuery(SHELF)
  const { lookUps, ended } = useLookUps(client, 'logos')
  const { logos, oldLogos } = data ?? {}
  const isAsked = ({ system }: Game) =>
    SYSTEM_LOGOS[system] !== undefined &&
    (logos?.[system] === undefined || oldLogos?.includes(system)) &&
    lookUps.mayAsk(system)
  const next = may && logos ? games.find(isAsked)?.system : undefined
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ended` is when the next may start
  useEffect(() => {
    if (!next) return
    const timer = setTimeout(
      () => {
        lookUps.run(next, async () => {
          const { file, later } = await fetchLogo({ data: { system: next } })
          lookUps.restsUntil = Date.now() + (later ? LOGO_REST_MS : LOGO_PAUSE_MS)
          if (!later) {
            return change(client, (old) => ({
              logos: { ...old.logos, [next]: file },
              oldLogos: old.oldLogos.filter((id) => id !== next),
            }))
          }
          if (++rests > MOST_RESTS) throw new Error('Wikimedia is too busy.')
        })
      },
      Math.max(0, lookUps.restsUntil - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [client, next, lookUps, ended])
}

/** The saved logo of a console, when there is one. */
export function useSystemLogo(id: SystemId): string | undefined {
  const { data } = useQuery(SHELF)
  return data?.logos[id] ?? undefined
}

/** All of them, for the cases. */
export function useLogos() {
  return useQuery(SHELF).data?.logos
}

/** How long the games must stay as they are before the first is looked up, and before the others. */
const SETTLE_MS = 250
const AHEAD_MS = 1500

/**
 * Gets what the console's own home screen has behind these games, the first game first. It
 * comes from the console itself, so this also happens while nothing may be looked up online.
 */
export function useScenes(games: readonly Game[]) {
  const client = useQueryClient()
  const starting = useStarting()
  const { lookUps, ended } = useLookUps(client, 'scenes')
  const next = games.find((g) => g.installed && !g.scene && lookUps.mayAsk(g.id))?.id
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ended` is when the next may start
  useEffect(() => {
    if (!next || starting) return
    const timer = setTimeout(() => {
      lookUps.run(next, async () => {
        const scene = await fetchScene({ data: { titleId: next } })
        lookUps.forget(next)
        if (!scene) return
        change(client, ({ installed }) => ({
          installed: installed.map((g) => (g.titleId === next ? { ...g, scene } : g)),
        }))
      })
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [client, next, starting, lookUps, ended])
}

/**
 * Looks for the wide pictures and logos of these games, unless that was done before: one
 * at a time, the first game first. The others are there by the time they are in focus.
 */
export function useHeroes(games: readonly Game[], key: string) {
  const client = useQueryClient()
  const online = useOnline()
  const starting = useStarting()
  const { lookUps, ended } = useLookUps(client, 'heroes')
  // The list is a new one with every cover that is found, which must not start the wait again.
  const names = games.map((g) => g.art).join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `names` stands for `games`, and `ended` is when the next may start
  useEffect(() => {
    if (!online || starting) return
    const known = client.getQueryData(SHELF.queryKey)?.heroes
    const at = games.findIndex(({ art, system }) => {
      // Nobody has key art of a settings screen.
      if (isTile(system) || !lookUps.mayAsk(art)) return false
      const hero = known?.[art]
      return !hero || !isSettled(hero, key)
    })
    const game = games[at]
    if (!game) return
    const { art, system, title } = game
    const timer = setTimeout(
      () => {
        lookUps.run(art, async () => {
          const ahead = games.map((g) => g.title)
          const { later, ...found } = await fetchHero({ data: { system, title, key, ahead } })
          if (later) lookUps.delay(art)
          change(client, ({ heroes }) => ({ heroes: { ...heroes, [art]: found } }))
        })
      },
      at === 0 ? SETTLE_MS : AHEAD_MS,
    )
    return () => clearTimeout(timer)
  }, [client, names, key, online, starting, lookUps, ended])
}
