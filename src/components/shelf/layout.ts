import { z } from 'zod'
import { type Game, shelvesOf } from '@/lib/games'
import { isTile, SYSTEM_IDS } from '@/lib/systems'
import { compareTitles } from '@/lib/titles'

export const sorts = ['Default', 'A–Z', 'Z–A', 'System', 'Recent', 'Rating'] as const
export type Sort = (typeof sorts)[number]
export const sortLabels: Record<Sort, string> = {
  Default: 'Default',
  'A–Z': 'Title A–Z',
  'Z–A': 'Title Z–A',
  System: 'Console',
  Recent: 'Last played',
  Rating: 'My rating',
}
export const layouts = ['Shelf', 'Gallery', 'Compact', 'List'] as const
export type Layout = (typeof layouts)[number]
export const dimensions = {
  Shelf: { columns: 1, rows: 1 },
  Gallery: { columns: 6, rows: 2 },
  Compact: { columns: 10, rows: 3 },
  List: { columns: 1, rows: 7 },
}

const tab = z.union([
  z.enum(['all', 'recent', ...SYSTEM_IDS]),
  z.templateLiteral(['collection-', z.number()]),
])
export type TabId = z.infer<typeof tab>
export const statuses = ['Unplayed', 'Playing', 'Completed', 'Abandoned'] as const
export const presets = ['Classic', 'Minimal', 'Collector', 'Cinematic'] as const
export const looks = {
  Classic: { clock: true, hints: true, stats: true, label: true, description: true, idle: 60 },
  Minimal: { clock: true, hints: false, stats: false, label: false, description: false, idle: 60 },
  Collector: { clock: true, hints: true, stats: true, label: true, description: true, idle: 0 },
  Cinematic: {
    clock: false,
    hints: false,
    stats: false,
    label: true,
    description: false,
    idle: 30,
  },
}
const appearance = z.object({
  preset: z.enum(presets),
  clock: z.boolean(),
  hints: z.boolean(),
  stats: z.boolean(),
  label: z.boolean(),
  description: z.boolean(),
  idle: z.number().int().min(0).max(600),
})
export type Look = z.infer<typeof appearance>
export const classic: Look = { preset: 'Classic', ...looks.Classic }

export const layoutSchema = z.object({
  appearance: appearance.catch(classic),
  collections: z
    .array(
      z.object({
        id: z.templateLiteral(['collection-', z.number()]),
        name: z.string().min(1).max(18),
        members: z.array(z.string()),
      }),
    )
    .default([]),
  progress: z.record(z.string(), z.enum(statuses)).catch({}),
  ratings: z.record(z.string(), z.number().int().min(0).max(5)).catch({}),
  pinned: z.array(z.string()).catch([]),
  sorting: z.record(z.string(), z.enum(sorts)).catch({}),
  order: z.array(tab).catch([]),
  hidden: z.array(tab).catch([]),
  views: z.record(z.string(), z.enum(layouts)).catch({}),
})
export type Preferences = z.infer<typeof layoutSchema>
export const defaults = layoutSchema.parse({})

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

export function cycleView(prefs: Preferences, id: TabId) {
  const current = viewFor(prefs, id)
  const next = layouts[(layouts.indexOf(current) + 1) % layouts.length] ?? 'Shelf'
  return { ...prefs, views: { ...prefs.views, [id]: next } }
}

export function navigate(layout: Layout, index: number, count: number, key: string) {
  if (layout === 'Shelf') return index + (key === 'right' ? 1 : key === 'left' ? -1 : 0)
  const { columns } = dimensions[layout]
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
    Math.max(0, Math.min(row - Math.floor(rows / 2), Math.ceil(count / columns) - rows)) * columns
  )
}

export function cycleSort(prefs: Preferences, id: TabId) {
  const current = prefs.sorting[id] ?? 'Default'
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
  const sort = prefs.sorting[id] ?? 'Default'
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

export function viewFor(prefs: Preferences, id: TabId): Layout {
  return prefs.views[id] ?? (prefs.appearance.preset === 'Collector' ? 'Gallery' : 'Shelf')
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
