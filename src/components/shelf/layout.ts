import { z } from 'zod'
import { type Game, shelvesOf } from '@/lib/games'
import { isTile, SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { compareTitles, titleKey, withoutEdition } from '@/lib/titles'
import { backdrops, densities, spacings } from './density'

/** `Default`: by title, with media and apps after the games. */
export const sorts = ['Default', 'Z–A', 'System', 'Recent', 'Rating'] as const
/** `A–Z` is in older files. It was the same order, but for the apps. */
export type Sort = (typeof sorts)[number] | 'A–Z'
export const sortLabels: Record<Sort, string> = {
  Default: 'Title A–Z',
  'A–Z': 'Title A–Z',
  'Z–A': 'Title Z–A',
  System: 'Console',
  Recent: 'Last played',
  Rating: 'My rating',
}
export const layouts = [
  'Showcase',
  'Bookshelf',
  'Disc',
  'Gallery',
  'Compact',
  'List',
  'Orbit',
] as const
export type Layout = (typeof layouts)[number]
/** The views with cases that stand on a floor. Orbit draws its own ring. */
export type CaseView = 'Showcase' | 'Bookshelf' | 'Disc'
export const isCases = (layout: Layout): layout is CaseView =>
  layout === 'Showcase' || layout === 'Bookshelf' || layout === 'Disc'
export const viewLines: Record<Layout, string> = {
  Showcase: 'One big case in the middle',
  Bookshelf: 'Every game side by side on a shelf',
  Disc: 'One case with its disc, over the picture of the game',
  Orbit: 'Browse a ring of cases around the selected game',
  Gallery: 'Large covers in rows',
  Compact: 'Small covers, many at once',
  List: 'Titles, with the cover beside them',
}
export const dimensions = {
  Showcase: { columns: 1, rows: 1 },
  Bookshelf: { columns: 1, rows: 1 },
  Disc: { columns: 1, rows: 1 },
  Orbit: { columns: 1, rows: 1 },
  Gallery: { columns: 7, rows: 2 },
  Compact: { columns: 10, rows: 3 },
  List: { columns: 1, rows: 7 },
}

const tab = z.union([
  z.enum(['all', 'recent', ...SYSTEM_IDS]),
  z.templateLiteral(['collection-', z.number()]),
])
export type TabId = z.infer<typeof tab>
export const statuses = ['Playing', 'Completed', 'Abandoned'] as const
export const presets = ['Classic', 'Minimal', 'Collector', 'Cinematic'] as const
export const looks = {
  Classic: {
    clock: true,
    hints: true,
    stats: true,
    label: true,
    logos: true,
    description: true,
    idle: 60,
  },
  Minimal: {
    clock: true,
    hints: false,
    stats: false,
    label: false,
    logos: true,
    description: false,
    idle: 60,
  },
  Collector: {
    clock: true,
    hints: true,
    stats: true,
    label: true,
    logos: true,
    description: true,
    idle: 0,
  },
  Cinematic: {
    clock: false,
    hints: false,
    stats: false,
    label: true,
    logos: true,
    description: false,
    idle: 30,
  },
}
const appearance = z.object({
  preset: z.enum(presets),
  clock: z.boolean(),
  hints: z.boolean(),
  stats: z.boolean(),
  /** Not used any more, but the version before this one resets the whole look without it. */
  label: z.boolean().catch(true),
  /** Called `logo` before, when it was off for everybody who had not looked for it. */
  logos: z.boolean().catch(true),
  description: z.boolean(),
  idle: z.number().int().min(0).max(600),
})
export type Look = z.infer<typeof appearance>
export const classic: Look = { preset: 'Classic', ...looks.Classic }

/** Reads a list or a table without the entries that are damaged or from a later version. */
const listOf = <T extends z.ZodType>(entry: T) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list.flatMap((item): z.infer<T>[] => {
        const read = entry.safeParse(item)
        return read.success ? [read.data] : []
      }),
    )
const tableOf = <T extends z.ZodType>(entry: T) =>
  z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((table) =>
      Object.fromEntries(
        Object.entries(table).flatMap(([key, item]): [string, z.infer<T>][] => {
          const read = entry.safeParse(item)
          return read.success ? [[key, read.data]] : []
        }),
      ),
    )

/** `Shelf` is what older files call the first of them. */
const view = z.enum([...layouts, 'Shelf']).transform((v) => (v === 'Shelf' ? 'Showcase' : v))

export const layoutSchema = z.object({
  density: z.enum(densities).catch('Standard'),
  backdrop: z.enum(backdrops).catch('Game picture'),
  spacing: z.enum(spacings).catch('Standard'),
  appearance: appearance.catch(classic),
  collections: listOf(
    z.object({
      id: z.templateLiteral(['collection-', z.number()]),
      name: z.string().min(1).max(18),
      members: listOf(z.string()),
    }),
  ),
  progress: tableOf(z.enum(statuses)),
  ratings: tableOf(z.number().int().min(0).max(5)),
  pinned: listOf(z.string()),
  sorting: tableOf(z.enum([...sorts, 'A–Z'])),
  order: listOf(tab),
  hidden: listOf(tab),
  views: tableOf(view),
  /** For the tabs that have none of their own. */
  browseView: view.optional().catch(undefined),
})
export type Preferences = z.infer<typeof layoutSchema>
export const defaults = layoutSchema.parse({})

/**
 * A game from the list gets the number of its package once it is installed. What was
 * saved under its old name goes with it. The same object when there is nothing to move.
 */
export function adopt(prefs: Preferences, games: Game[]): Preferences {
  const ids = new Set(games.map((g) => g.id))
  // By the names that `buildGames` takes a listed game away for: also the one it was found
  // under, and that of the game it is an edition of.
  const names = games
    .filter((g) => g.installed)
    .flatMap(({ id, system, title, detected }) => [
      { id, system: detected.system, key: titleKey(detected.title) },
      { id, system, key: titleKey(title) },
    ])
  const moved = new Map(
    [
      ...names.map((n): [string, string] => [`${n.system}:${withoutEdition(n.key)}`, n.id]),
      // Last, so that these count for more when a game and its remaster are both installed.
      ...names.map((n): [string, string] => [`${n.system}:${n.key}`, n.id]),
    ].filter(([old]) => !ids.has(old)),
  )
  const lists = [prefs.pinned, ...prefs.collections.map((c) => c.members)]
  const used = [...lists.flat(), ...Object.keys(prefs.ratings), ...Object.keys(prefs.progress)]
  if (!used.some((id) => moved.has(id))) return prefs
  const list = (old: string[]) => [...new Set(old.map((id) => moved.get(id) ?? id))]
  const table = <T>(old: Record<string, T>): Record<string, T> => {
    const renamed = Object.entries(old).map(([id, v]): [string, T] => [moved.get(id) ?? id, v])
    // What was said about the installed game itself counts for more.
    return {
      ...Object.fromEntries(renamed),
      ...Object.fromEntries(Object.entries(old).filter(([id]) => ids.has(id))),
    }
  }
  return {
    ...prefs,
    pinned: list(prefs.pinned),
    ratings: table(prefs.ratings),
    progress: table(prefs.progress),
    collections: prefs.collections.map((c) => ({ ...c, members: list(c.members) })),
  }
}

export function orderedTabs(ids: TabId[], prefs: Preferences, includeHidden = false) {
  return [...new Set([...prefs.order, ...ids])].filter(
    (id) => ids.includes(id) && (includeHidden || id === 'all' || !prefs.hidden.includes(id)),
  )
}

export function moveTab(ids: TabId[], prefs: Preferences, id: TabId, step: number) {
  // Keep a place for systems that are temporarily absent.
  const order = [...new Set([...prefs.order, ...ids])]
  const available = orderedTabs(ids, prefs, true)
  const target = available[available.indexOf(id) + step]
  if (!target) return prefs
  return {
    ...prefs,
    order: order.map((item) => (item === id ? target : item === target ? id : item)),
  }
}

export const setView = (prefs: Preferences, id: TabId, view: Layout): Preferences => ({
  ...prefs,
  views: { ...prefs.views, [id]: view },
})

/** Also for the tabs that have a view of their own, and for those still to come. */
export const setEveryView = (prefs: Preferences, view: Layout): Preferences => ({
  ...prefs,
  browseView: view,
  views: {},
})

export function cycleView(prefs: Preferences, id: TabId) {
  const current = viewFor(prefs, id)
  const next = layouts[(layouts.indexOf(current) + 1) % layouts.length] ?? 'Showcase'
  return setView(prefs, id, next)
}

export function navigate(layout: Layout, index: number, count: number, key: string) {
  const by = key === 'right' ? 1 : key === 'left' ? -1 : 0
  if (layout === 'Orbit') return count ? (index + by + count) % count : 0
  const { columns, rows } = dimensions[layout]
  // Along the cases only left and right move: up and down lead to what is around them.
  // In a list they turn a page.
  if (isCases(layout) || (layout === 'List' && by)) {
    return Math.max(0, Math.min(count - 1, index + by * rows))
  }
  if (key === 'left' && index % columns) return index - 1
  if (key === 'right' && (index + 1) % columns && index + 1 < count) return index + 1
  if (key === 'up' && index >= columns) return index - columns
  if (key === 'down' && Math.floor(index / columns) < Math.floor((count - 1) / columns))
    return Math.min(count - 1, index + columns)
  return index
}

export function windowStart(layout: Layout, index: number, count: number) {
  const { columns, rows } = dimensions[layout]
  const row = Math.floor(index / columns)
  return (
    Math.max(0, Math.min(row - Math.floor((rows - 1) / 2), Math.ceil(count / columns) - rows)) *
    columns
  )
}

export function sortFor(prefs: Preferences, id: TabId): (typeof sorts)[number] {
  const sort = prefs.sorting[id] ?? 'Default'
  return sort === 'A–Z' ? 'Default' : sort
}

export type Status = (typeof statuses)[number]
/** What a tab is narrowed down to. `None`: the games without a status. */
export interface Filter {
  system?: SystemId
  status?: Status | 'None'
}
export const isFiltered = (filter: Filter) => Boolean(filter.system || filter.status)

/** `keep`: a game that is open. It stays when what is done to it means that it no longer fits. */
export function filterGames(games: Game[], filter: Filter, prefs: Preferences, keep?: string) {
  if (!isFiltered(filter)) return games
  return games.filter(
    (g) =>
      g.id === keep ||
      ((!filter.system || g.system === filter.system) &&
        (!filter.status || (prefs.progress[g.id] ?? 'None') === filter.status)),
  )
}

/** Said on the button when a tab is as usual. */
export const UNSORTED = 'Sort'

/** What the button for it says: that some of the games are left out counts for more. */
export function sortSummary(sort: Sort, { system: id, status }: Filter): string {
  if (id && status) return 'Filtered'
  if (id) return system(id).short
  if (status) return statusLabel(status)
  return sort === 'Default' ? UNSORTED : sortLabels[sort]
}
export const statusLabel = (status: Status | 'None') => (status === 'None' ? 'No status' : status)

export function cycleSort(prefs: Preferences, id: TabId) {
  const current = sortFor(prefs, id)
  const next = sorts[(sorts.indexOf(current) + 1) % sorts.length] ?? 'Default'
  return { ...prefs, sorting: { ...prefs.sorting, [id]: next } }
}

export function homeTabs(games: Game[], prefs: Preferences): TabId[] {
  return ['all', 'recent', ...prefs.collections.map((c) => c.id), ...shelvesOf(games).slice(1)]
}

export function tabNames(names: Record<string, string>, prefs: Preferences) {
  return { ...names, ...Object.fromEntries(prefs.collections.map((c) => [c.id, c.name])) }
}

export function gamesForTab(
  games: Game[],
  id: TabId,
  prefs: Preferences,
  history: Record<string, number> = {},
) {
  if (id === 'recent') {
    return games
      .filter((g) => !isTile(g.system) && (history[g.id] ?? 0) > 0)
      .sort((a, b) => (history[b.id] ?? 0) - (history[a.id] ?? 0))
      .slice(0, 20)
  }
  const group = prefs.collections.find((c) => c.id === id)
  const members = new Set(group?.members)

  const items =
    id === 'all' ? games : games.filter((g) => (group ? members.has(g.id) : g.system === id))
  const sort = sortFor(prefs, id)
  if (sort === 'Default' && !prefs.pinned.length) return items
  const pinned = new Set(prefs.pinned)
  return [...items].sort((a, b) => {
    const priority = Number(pinned.has(b.id)) - Number(pinned.has(a.id))
    if (priority || sort === 'Default') return priority
    if (sort === 'Recent' || sort === 'Rating') {
      const values = sort === 'Recent' ? history : prefs.ratings
      const diff = (values[b.id] ?? 0) - (values[a.id] ?? 0)
      if (diff) return diff
    }
    if (sort === 'System' && a.system !== b.system)
      return SYSTEM_IDS.indexOf(a.system) - SYSTEM_IDS.indexOf(b.system)
    return compareTitles(a.title, b.title) * (sort === 'Z–A' ? -1 : 1)
  })
}

/** `5 games`, or `5 apps` where there is nothing else. */
export function countOf(games: Game[]): string {
  const apps = games.length > 0 && games.every((g) => isTile(g.system))
  return `${games.length} ${apps ? 'app' : 'game'}${games.length === 1 ? '' : 's'}`
}

/** What a tab says while there is nothing on it. */
export function emptyText(id: TabId): { title: string; advice: string } {
  if (id === 'recent') {
    // Either nothing was played, or the console did not say so: there is no telling which.
    return {
      title: 'No play times yet',
      advice: 'Games you play show up here, the latest first. This needs websrv on the console.',
    }
  }
  if (id === 'media') {
    return {
      title: 'No media or homebrew yet',
      advice: 'Homebrew and media apps you install show up here.',
    }
  }
  if (id.startsWith('collection-')) {
    return {
      title: 'This collection is empty',
      advice: 'To add a game, press Options on it and choose Collections.',
    }
  }
  return { title: 'No games here yet', advice: 'Games you install show up here.' }
}

export function viewFor(prefs: Preferences, id: TabId): Layout {
  return (
    prefs.views[id] ??
    prefs.browseView ??
    (prefs.appearance.preset === 'Collector' ? 'Gallery' : 'Showcase')
  )
}
export function toggleMember(prefs: Preferences, id: TabId, game: string) {
  return {
    ...prefs,
    collections: prefs.collections.map((c) =>
      c.id !== id
        ? c
        : {
            ...c,
            members: c.members.includes(game)
              ? c.members.filter((g) => g !== game)
              : [...c.members, game],
          },
    ),
  }
}
export function removeCollection(prefs: Preferences, id: TabId) {
  const { [id]: _view, ...views } = prefs.views
  const { [id]: _sort, ...sorting } = prefs.sorting
  return {
    ...prefs,
    collections: prefs.collections.filter((c) => c.id !== id),
    hidden: prefs.hidden.filter((t) => t !== id),
    order: prefs.order.filter((t) => t !== id),
    views,
    sorting,
  }
}
