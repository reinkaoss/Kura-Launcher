import { useAppInfo } from '@prosperokit/react'
import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from '@/components/ui/toast'
import { fetchAppIcons } from '@/server/apps'
import { fetchInstalled } from '@/server/console'
import { fetchHero, fetchScan } from '@/server/covers'
import { fetchFacts } from '@/server/facts'
import { writeEdits, writeSettings } from '@/server/settings'
import { readShelf, type Shelf } from '@/server/shelf'
import { STOCK_APPS } from './apps'
import { findAppArt, findArt, LISTED } from './collection'
import { buildGames, type Edit, type Edits, type Game, mergeEdit } from './games'
import { isSettled } from './heroes'
import { useLookUps } from './look-ups'
import { startMarked, startProven, useStarting } from './safe-start'
import { defaultSettings, type Settings } from './settings'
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
 * Until the saved settings are known, no 3D code may run: it may be switched
 * off because it took the console down.
 */
const UNKNOWN: Settings = { ...defaultSettings, cases3d: false }

function change(client: QueryClient, next: (shelf: Shelf) => Partial<Shelf>) {
  client.setQueryData(SHELF.queryKey, (old) => old && { ...old, ...next(old) })
}

/** What is saved. Waits for it to be read, so that nothing is written over unseen. */
async function saved(client: QueryClient): Promise<Shelf> {
  return client.getQueryData(SHELF.queryKey) ?? (await client.ensureQueryData(SHELF))
}

/** True once `done` has taken too long. */
function useOverdue(done: boolean): boolean {
  const [overdue, setOverdue] = useState(false)
  useEffect(() => {
    if (done) return
    const timer = setTimeout(() => setOverdue(true), PATIENCE_MS)
    return () => clearTimeout(timer)
  }, [done])
  return overdue
}

function notSaved(error: Error) {
  toast({ title: 'Not saved', description: error.message, variant: 'destructive' })
}

/** Whether artwork may be looked for: on a console only while it is switched on. */
function useOnline(): boolean {
  const { platform } = useAppInfo()
  const { data } = useQuery(SHELF)
  return platform !== 'ps5' || data?.settings.onlineArt === true
}

export function useSettings() {
  const client = useQueryClient()
  const { data, isFetched } = useQuery(SHELF)
  const overdue = useOverdue(isFetched)
  const { mutateAsync } = useMutation({
    mutationFn: (next: Settings) => writeSettings({ data: next }),
    scope: { id: 'settings' },
    onError: notSaved,
  })
  const update = useCallback(
    /** Resolves once it is saved, or could not be, which is told on screen. */
    async (patch: Partial<Settings>): Promise<void> => {
      if (!client.getQueryData(SHELF.queryKey)) {
        const error = await saved(client).then(
          () => null,
          (e: Error) => e,
        )
        if (error) return notSaved(error)
      }
      // The server goes by the file, so look-ups may start only once it says so.
      if (patch.onlineArt) {
        const { settings } = await saved(client)
        const done = await mutateAsync({ ...settings, ...patch }).then(
          () => true,
          () => false,
        )
        if (done) change(client, (old) => ({ settings: { ...old.settings, ...patch } }))
        return
      }
      change(client, ({ settings, heroes }) => ({
        settings: { ...settings, ...patch },
        // Another key may find what the last one could not.
        ...('steamGridDbKey' in patch && {
          heroes: Object.fromEntries(
            Object.entries(heroes).map(([name, hero]) => [name, { ...hero, keyed: false }]),
          ),
        }),
      }))
      const { settings } = await saved(client)
      await mutateAsync(settings).catch(() => {})
    },
    [client, mutateAsync],
  )
  return { settings: data?.settings ?? UNKNOWN, ready: isFetched || overdue, update }
}

/**
 * Asks the console what is installed and for its own icons, once each time the
 * app is started, and only when the shelf is open: either may take seconds.
 */
function useConsole(showApps: boolean) {
  const client = useQueryClient()
  const { platform } = useAppInfo()
  const { data: shelf } = useQuery(SHELF)
  const list = useQuery({
    queryKey: ['console', 'games'],
    enabled: shelf !== undefined,
    gcTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      // The answer may take seconds, and the start of the 3D shelf is marked in the same
      // queue. With a list from last time there is no hurry.
      await (shelf?.installed.length ? startProven() : startMarked())
      const installed = await fetchInstalled().catch(() => null)
      if (installed) change(client, () => ({ installed }))
      if (installed) return 'console'
      return (await saved(client)).installed.length ? 'saved' : 'nowhere'
    },
  })
  useQuery({
    queryKey: ['console', 'icons'],
    enabled: list.isFetched && showApps && platform === 'ps5',
    gcTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      await startProven()
      const icons = await fetchAppIcons()
      change(client, () => ({ icons }))
      return true
    },
  })
  return { from: list.data, asked: list.isFetched }
}

/** The games on the shelf, and the one way to change them. */
export function useLibrary() {
  const client = useQueryClient()
  const { settings, update } = useSettings()
  const { showCollection, showHidden, showApps } = settings
  const { data: shelf, isFetched } = useQuery(SHELF)
  const { from, asked } = useConsole(showApps)
  // With no list from last time, the console's answer is worth a short wait.
  const complete = isFetched && (asked || !shelf || shelf.installed.length > 0)
  const overdue = useOverdue(complete)
  const ready = complete || overdue

  const { installed, icons, edits, found, heroes, facts, outdated } = shelf ?? {}
  const sources = useMemo(
    () => ({
      installed: installed ?? [],
      listed: LISTED,
      stock: showApps
        ? STOCK_APPS.map(({ id, name, art, starts }) => ({
            id,
            name,
            starts,
            icon: icons?.[id] ?? findAppArt(art),
          }))
        : [],
      edits: edits ?? {},
      art: findArt,
      found,
      heroes,
      facts,
    }),
    [installed, icons, edits, found, heroes, facts, showApps],
  )
  const games = useMemo(
    () =>
      ready
        ? buildGames(sources).filter(
            (g) => (showCollection || g.installed || g.stock) && (showHidden || !g.hidden),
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
        change(client, ({ facts }) => ({ facts: { ...facts, [name]: fact } }))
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

  return { games, ready, from, settings, update, edit, preview }
}

/** How long a game must stay in focus before its wide picture is looked for. */
const SETTLE_MS = 250

/** Looks for the wide picture of the game in focus, unless that was done before. */
export function useHero(game: Game | undefined, key: string) {
  const client = useQueryClient()
  const online = useOnline()
  const starting = useStarting()
  const { lookUps, ended } = useLookUps(client, 'heroes')
  const { art, system, title } = game ?? {}
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ended` is when the next may start
  useEffect(() => {
    // Nobody has key art of a settings screen.
    if (!art || !system || isTile(system) || !title) return
    if (!online || starting || !lookUps.mayAsk(art)) return
    const known = client.getQueryData(SHELF.queryKey)?.heroes[art]
    if (known && isSettled(known, key)) return
    const timer = setTimeout(() => {
      lookUps.run(art, async () => {
        const found = await fetchHero({ data: { system, title, key } })
        change(client, ({ heroes }) => ({ heroes: { ...heroes, [art]: found } }))
      })
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [client, art, system, title, key, online, starting, lookUps, ended])
}
