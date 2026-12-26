import { z } from 'zod'
import type { Game, ShelfId } from '@/lib/games'
import { SYSTEM_IDS } from '@/lib/systems'
import { compareTitles } from '@/lib/titles'

const sorts = ['Default', 'A–Z', 'Z–A', 'System'] as const
export const layouts = ['Shelf', 'Gallery', 'Compact', 'List'] as const
export type Layout = (typeof layouts)[number]
export const dimensions = {
  Shelf: { columns: 1, rows: 1 },
  Gallery: { columns: 6, rows: 2 },
  Compact: { columns: 10, rows: 3 },
  List: { columns: 1, rows: 7 },
}

const tab = z.enum(['all', ...SYSTEM_IDS])
export const layoutSchema = z.object({
  pinned: z.array(z.string()).catch([]),
  sorting: z.record(z.string(), z.enum(sorts)).catch({}),
  order: z.array(tab).catch([]),
  hidden: z.array(tab).catch([]),
  views: z.record(z.string(), z.enum(layouts)).catch({}),
})
export type Preferences = z.infer<typeof layoutSchema>
export const defaults = layoutSchema.parse({})

export function orderedTabs(ids: ShelfId[], prefs: Preferences, includeHidden = false) {
  return [...new Set([...prefs.order, ...ids])].filter(
    (id) => ids.includes(id) && (includeHidden || id === 'all' || !prefs.hidden.includes(id)),
  )
}

export function moveTab(ids: ShelfId[], prefs: Preferences, id: ShelfId, step: number) {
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

export function cycleView(prefs: Preferences, id: ShelfId) {
  const current = prefs.views[id] ?? 'Shelf'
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

export function cycleSort(prefs: Preferences, id: ShelfId) {
  const current = prefs.sorting[id] ?? 'Default'
  const next = sorts[(sorts.indexOf(current) + 1) % sorts.length] ?? 'Default'
  return { ...prefs, sorting: { ...prefs.sorting, [id]: next } }
}

export function gamesForTab(games: Game[], id: ShelfId, prefs: Preferences) {
  const items = id === 'all' ? games : games.filter((g) => g.system === id)
  const sort = prefs.sorting[id] ?? 'Default'
  if (sort === 'Default' && !prefs.pinned.length) return items
  const pinned = new Set(prefs.pinned)
  return [...items].sort((a, b) => {
    const priority = Number(pinned.has(b.id)) - Number(pinned.has(a.id))
    if (priority || sort === 'Default') return priority
    if (sort === 'System' && a.system !== b.system)
      return SYSTEM_IDS.indexOf(a.system) - SYSTEM_IDS.indexOf(b.system)
    return compareTitles(a.title, b.title) * (sort === 'Z–A' ? -1 : 1)
  })
}
