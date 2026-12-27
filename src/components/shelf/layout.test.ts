import { expect, it } from 'vitest'
import type { Game, ShelfId } from '@/lib/games'
import {
  cycleSort,
  cycleView,
  defaults,
  dimensions,
  gamesForTab,
  layoutSchema,
  moveTab,
  navigate,
  orderedTabs,
  removeCollection,
  toggleMember,
  viewFor,
  windowStart,
} from './layout'

const tabs: ShelfId[] = ['all', 'ps5', 'ps4', 'media']
it('keeps a way back to all games and restores hidden systems in the editor', () => {
  const prefs = layoutSchema.parse({
    hidden: ['all', 'ps4'],
    order: ['ps4', 'ps4', 'n64', 'media'],
  })
  expect(orderedTabs(tabs, prefs)).toEqual(['media', 'all', 'ps5'])
  expect(orderedTabs(tabs, prefs, true)).toEqual(['ps4', 'media', 'all', 'ps5'])
  expect(moveTab(tabs, prefs, 'media', -1).order).toEqual(['media', 'n64', 'ps4', 'all', 'ps5'])
})
it('cycles each view independently, including after a save and reload', () => {
  let prefs = defaults
  for (const layout of ['Gallery', 'Compact', 'List', 'Shelf']) {
    prefs = layoutSchema.parse(JSON.parse(JSON.stringify(cycleView(prefs, 'ps4'))))
    expect(prefs.views.ps4).toBe(layout)
    expect(prefs.views.ps5).toBeUndefined()
  }
})
it('keeps the cursor in a short final row and prevents horizontal wrapping', () => {
  expect(navigate('Compact', 19, 22, 'down')).toBe(21)
  expect(navigate('Compact', 21, 22, 'down')).toBe(21)
  expect(navigate('Gallery', 5, 22, 'right')).toBe(5)
  expect(navigate('Gallery', 6, 22, 'left')).toBe(6)
  expect(navigate('List', 6, 22, 'up')).toBe(5)
})
it('always renders the selection inside a bounded window of rows', () => {
  for (const layout of ['Gallery', 'Compact', 'List'] as const) {
    const { rows, columns } = dimensions[layout]
    for (let i = 0; i < 503; i++) {
      const start = windowStart(layout, i, 503)
      expect(start % columns).toBe(0)
      expect(i >= start && i < start + rows * columns).toBe(true)
    }
  }
})
it('keeps pins first while sorting within a tab without mutating the library', () => {
  const games = ['Zulu', 'Lime', 'Apple'].map(
    (title) => ({ title, id: title, system: 'ps5' }) as Game,
  )
  const prefs = cycleSort({ ...defaults, pinned: ['Zulu'] }, 'ps5')
  expect(gamesForTab(games, 'ps5', prefs).map((g) => g.id)).toEqual(['Zulu', 'Apple', 'Lime'])
  expect(gamesForTab(games, 'all', prefs)).toEqual(games)
  expect(gamesForTab(games, 'ps4', prefs)).toEqual([])
})

it('orders Continue Playing by history, excluding tiles, missing dates and old entries', () => {
  const games = Array.from(
    { length: 23 },
    (_, i) => ({ id: String(i), system: i === 22 ? 'media' : 'ps5' }) as Game,
  )
  const history = Object.fromEntries(games.slice(1).map((g) => [g.id, Number(g.id)]))
  const recent = gamesForTab(games, 'recent', { ...defaults, pinned: ['1'] }, history)
  expect(recent).toEqual(games.slice(2, 22).reverse())
  expect(gamesForTab(games, 'recent', defaults)).toEqual([])
})
it('stores collection membership independently of games and removes its tab settings', () => {
  const id = 'collection-123'
  const prefs = layoutSchema.parse({
    collections: [{ id, name: 'Weekend', members: [] }],
    order: [id, 'all'],
    hidden: [id],
    views: { [id]: 'List' },
    sorting: { [id]: 'System' },
    ratings: { a: 4 },
    pinned: ['a'],
  })
  const added = layoutSchema.parse(JSON.parse(JSON.stringify(toggleMember(prefs, id, 'a'))))
  const games = [{ id: 'a' }, { id: 'b' }] as Game[]
  expect(gamesForTab(games, id, added)).toEqual([games[0]])
  expect(toggleMember(added, id, 'a')).toEqual(prefs)
  expect(removeCollection(added, id)).toEqual({
    ...defaults,
    order: ['all'],
    ratings: { a: 4 },
    pinned: ['a'],
  })
})
it('preserves older preferences and gives explicit tab views priority over presets', () => {
  const prefs = layoutSchema.parse({ views: { ps5: 'Compact' } })
  expect(prefs.appearance.preset).toBe('Classic')
  prefs.appearance = { ...prefs.appearance, preset: 'Collector' }
  expect(viewFor(prefs, 'all')).toBe('Gallery')
  expect(viewFor(prefs, 'ps5')).toBe('Compact')
})
