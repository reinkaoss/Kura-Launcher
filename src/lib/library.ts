import { useAppInfo } from '@prosperokit/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { toast } from '@/components/ui/toast'
import { fetchAppIcons, readAppIcons } from '@/server/apps'
import { readInstalled } from '@/server/console'
import { fetchHero, fetchScan, readFound, readHeroes } from '@/server/covers'
import { readEdits, readSettings, writeEdits, writeSettings } from '@/server/settings'
import { STOCK_APPS } from './apps'
import { findAppArt, findArt, LISTED } from './collection'
import { buildGames, type Edit, type Edits, type Game, mergeEdit } from './games'
import { type Heroes, isSettled } from './heroes'
import { defaultSettings, type Settings } from './settings'
import { isTile, type SystemId } from './systems'

const SETTINGS = ['settings']
const EDITS = ['edits']
const FOUND = ['found']
const HEROES = ['heroes']
const ICONS = ['app-icons']

// The console is asked for its icons once each time the app is started.
let iconsAsked = false

function notSaved(error: Error) {
  toast({ title: 'Not saved', description: error.message, variant: 'destructive' })
}

export function useSettings() {
  const client = useQueryClient()
  const { data, isFetched } = useQuery({ queryKey: SETTINGS, queryFn: () => readSettings() })
  const { mutateAsync } = useMutation({
    mutationFn: (next: Settings) => writeSettings({ data: next }),
    scope: { id: 'settings' },
    onError: notSaved,
  })
  const update = useCallback(
    /** Resolves once it is saved, or could not be, which is told on screen. */
    async (patch: Partial<Settings>): Promise<void> => {
      const next = { ...(client.getQueryData<Settings>(SETTINGS) ?? defaultSettings), ...patch }
      client.setQueryData(SETTINGS, next)
      await mutateAsync(next).catch(() => {})
      // Another key may find what the last one could not.
      if ('steamGridDbKey' in patch) await client.invalidateQueries({ queryKey: HEROES })
    },
    [client, mutateAsync],
  )
  return { settings: data ?? defaultSettings, ready: isFetched, update }
}

/** The games on the shelf, and the one way to change them. */
export function useLibrary() {
  const client = useQueryClient()
  const { settings, ready: settingsReady, update } = useSettings()
  const installed = useQuery({ queryKey: ['installed'], queryFn: () => readInstalled() })
  const edits = useQuery({ queryKey: EDITS, queryFn: () => readEdits() })
  const found = useQuery({ queryKey: FOUND, queryFn: () => readFound() })
  const heroes = useQuery({ queryKey: HEROES, queryFn: () => readHeroes() })
  const icons = useQuery({ queryKey: ICONS, queryFn: () => readAppIcons() })
  const ready =
    settingsReady &&
    installed.isFetched &&
    edits.isFetched &&
    found.isFetched &&
    heroes.isFetched &&
    icons.isFetched

  const { showCollection, showHidden, showApps } = settings
  const sources = useMemo(
    () => ({
      installed: installed.data?.games ?? [],
      stock: showApps
        ? STOCK_APPS.map(({ id, name, art, starts }) => ({
            id,
            name,
            starts,
            icon: icons.data?.[id] ?? findAppArt(art),
          }))
        : [],
      edits: edits.data ?? {},
      art: findArt,
      found: found.data,
      heroes: heroes.data,
    }),
    [installed.data, icons.data, edits.data, found.data, heroes.data, showApps],
  )
  const games = useMemo(
    () =>
      ready
        ? buildGames({ ...sources, listed: showCollection ? LISTED : [] }).filter(
            (g) => showHidden || !g.hidden,
          )
        : [],
    [ready, sources, showCollection, showHidden],
  )

  // The drawings stand in until the console's own icons have been read.
  const { platform } = useAppInfo()
  useEffect(() => {
    if (!ready || !showApps || platform !== 'ps5' || iconsAsked) return
    iconsAsked = true
    fetchAppIcons().then(
      (next) => client.setQueryData(ICONS, next),
      (e: unknown) => console.warn('apps: icons not read', e),
    )
  }, [ready, showApps, platform, client])

  const { mutate } = useMutation({
    mutationFn: (next: Edits) => writeEdits({ data: next }),
    scope: { id: 'edits' },
    onError: notSaved,
  })
  const edit = useCallback(
    (game: Game, change: Edit) => {
      const next = mergeEdit(client.getQueryData<Edits>(EDITS) ?? {}, game, change)
      client.setQueryData(EDITS, next)
      mutate(next)
    },
    [client, mutate],
  )

  /** The same game as if it were from another system; nothing is saved. */
  const preview = useCallback(
    (game: Game, id: SystemId): Game =>
      buildGames({
        ...sources,
        listed: LISTED,
        edits: mergeEdit(sources.edits, game, { system: id }),
      }).find((g) => g.id === game.id) ?? game,
    [sources],
  )

  // Looks for missing box scans, one at a time. Stops for this session when offline.
  const looking = useRef(false)
  const offline = useRef(false)
  useEffect(() => {
    if (!ready || looking.current || offline.current) return
    const known = found.data ?? {}
    const next = games.find((g) => g.scan && known[g.art] === undefined)
    if (!next) return
    const name = next.art
    looking.current = true
    fetchScan({ data: { system: next.system, title: next.title } }).then(
      (file) => {
        looking.current = false
        client.setQueryData(FOUND, (old: typeof known = {}) => ({ ...old, [name]: file }))
      },
      () => {
        looking.current = false
        offline.current = true
      },
    )
  }, [ready, games, found.data, client])

  return { games, ready, from: installed.data?.from, settings, update, edit, preview }
}

/** How long a game must stay in focus before its wide picture is looked for. */
const SETTLE_MS = 250

/** Looks for the wide picture of the game in focus, unless that was done before. */
export function useHero(game: Game | undefined, key: string) {
  const client = useQueryClient()
  const offline = useRef(false)
  const { art, system, title } = game ?? {}
  useEffect(() => {
    // Nobody has key art of a settings screen.
    if (!art || !system || isTile(system) || !title || offline.current) return
    const known = client.getQueryData<Heroes>(HEROES)?.[art]
    if (known && isSettled(known, key)) return
    const timer = setTimeout(() => {
      fetchHero({ data: { system, title, key } }).then(
        (found) => {
          client.setQueryData(HEROES, (old: Heroes = {}) => ({ ...old, [art]: found }))
        },
        () => {
          offline.current = true
        },
      )
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [client, art, system, title, key])
}
