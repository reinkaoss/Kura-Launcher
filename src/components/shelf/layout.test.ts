import { expect, it } from 'vitest'
import type { Game, ShelfId } from '@/lib/games'
import {
  adopt,
  countOf,
  cycleSort,
  cycleView,
  defaults,
  dimensions,
  filterGames,
  gamesForTab,
  layoutSchema,
  looks,
  moveTab,
  navigate,
  orderedTabs,
  removeCollection,
  setEveryView,
  setView,
  sortSummary,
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
  for (const layout of ['Bookshelf', 'Disc', 'Gallery', 'Compact', 'List', 'Orbit', 'Showcase']) {
    prefs = layoutSchema.parse(JSON.parse(JSON.stringify(cycleView(prefs, 'ps4'))))
    expect(prefs.views.ps4).toBe(layout)
    expect(prefs.views.ps5).toBeUndefined()
  }
})
it('keeps the cursor in a short final row and prevents horizontal wrapping', () => {
  expect(navigate('Compact', 19, 22, 'down')).toBe(21)
  expect(navigate('Compact', 21, 22, 'down')).toBe(21)
  expect(navigate('Gallery', 6, 22, 'right')).toBe(6)
  expect(navigate('Gallery', 7, 22, 'left')).toBe(7)
  expect(navigate('List', 6, 22, 'up')).toBe(5)
  // Left and right turn a page of a list.
  expect(navigate('List', 6, 22, 'right')).toBe(13)
  expect(navigate('List', 20, 22, 'right')).toBe(21)
  expect(navigate('List', 3, 22, 'left')).toBe(0)
})
it.each(['Showcase', 'Bookshelf', 'Disc'] as const)(
  'moves along %s with left and right only',
  (view) => {
    expect(navigate(view, 2, 5, 'up')).toBe(2)
    expect(navigate(view, 2, 5, 'down')).toBe(2)
    expect(navigate(view, 2, 5, 'left')).toBe(1)
    expect(navigate(view, 2, 5, 'right')).toBe(3)
    expect(navigate(view, 0, 5, 'left')).toBe(0)
    expect(navigate(view, 4, 5, 'right')).toBe(4)
  },
)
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
  expect(gamesForTab(games, 'ps5', prefs).map((g) => g.id)).toEqual(['Zulu', 'Lime', 'Apple'])
  // What an older version saved is the order that games have anyway.
  const old = layoutSchema.parse({ sorting: { ps5: 'A–Z' } })
  expect(gamesForTab(games, 'ps5', old)).toEqual(games)
  expect(cycleSort(old, 'ps5').sorting.ps5).toBe('Z–A')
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

it('groups by console, sorts titles within groups and remembers the choice per tab', () => {
  const games = [
    { id: 'a', title: 'Alpha', system: 'ps4' },
    { id: 'z', title: 'Zulu', system: 'ps5' },
    { id: 'b', title: 'Bravo', system: 'ps5' },
  ] as Game[]
  const prefs = layoutSchema.parse({ sorting: { all: 'System', ps5: 'Z–A' } })
  expect(gamesForTab(games, 'all', prefs).map((g) => g.id)).toEqual(['b', 'z', 'a'])
  expect(gamesForTab(games, 'ps5', prefs).map((g) => g.id)).toEqual(['z', 'b'])
})
it('orders ratings and play dates highest first and keeps unrated or unplayed games', () => {
  const games = ['Alpha', 'Bravo', 'Charlie'].map(
    (title) => ({ id: title, title, system: 'ps5' }) as Game,
  )
  const prefs = layoutSchema.parse({
    sorting: { all: 'Recent', ps5: 'Rating' },
    ratings: { Bravo: 2, Charlie: 5 },
  })
  expect(gamesForTab(games, 'all', prefs, { Bravo: 10, Charlie: 5 }).map((g) => g.id)).toEqual([
    'Bravo',
    'Charlie',
    'Alpha',
  ])
  expect(gamesForTab(games, 'ps5', prefs).map((g) => g.id)).toEqual(['Charlie', 'Bravo', 'Alpha'])
})

it('drops only what is damaged or unknown, and keeps the rest', () => {
  const prefs = layoutSchema.parse({
    collections: [
      { id: 'collection-1', name: 'Weekend', members: ['a', 7] },
      { id: 'collection-2', name: 'x'.repeat(40), members: [] },
      'nonsense',
    ],
    ratings: { a: 4, b: 9 },
    progress: { a: 'Someday', b: 'Playing' },
    pinned: ['a', null],
    order: ['ps5', 'dreamcube'],
    views: 'Gallery',
  })
  expect(prefs.collections).toEqual([{ id: 'collection-1', name: 'Weekend', members: ['a'] }])
  expect(prefs.ratings).toEqual({ a: 4 })
  expect(prefs.progress).toEqual({ b: 'Playing' })
  expect(prefs.pinned).toEqual(['a'])
  expect(prefs.order).toEqual(['ps5'])
  expect(prefs.views).toEqual({})
})
it('takes what was saved for a listed game along to the same game once installed', () => {
  const listed = { id: 'ps5:returnal', title: 'Returnal', system: 'ps5' } as Game
  const installed = { ...listed, id: 'PPSA01284', installed: true, detected: listed } as Game
  const prefs = layoutSchema.parse({
    pinned: [listed.id],
    ratings: { [listed.id]: 5 },
    progress: { [listed.id]: 'Playing' },
    collections: [{ id: 'collection-1', name: 'Weekend', members: [listed.id, 'other'] }],
  })
  expect(adopt(prefs, [listed])).toBe(prefs)
  const moved = adopt(prefs, [installed])
  expect(moved.pinned).toEqual([installed.id])
  expect(moved.ratings).toEqual({ [installed.id]: 5 })
  expect(moved.progress).toEqual({ [installed.id]: 'Playing' })
  expect(moved.collections[0]?.members).toEqual([installed.id, 'other'])
  expect(adopt(moved, [installed])).toBe(moved)
})
it('also takes it along to a later edition, and to a game that was renamed or moved', () => {
  const have = (id: string, title: string, detected = title, system = 'ps4') =>
    ({ id, title, system, installed: true, detected: { title: detected, system: 'ps4' } }) as Game
  const pinned = (id: string, ...games: Game[]) =>
    adopt({ ...defaults, pinned: [id] }, games).pinned
  const first = have('CUSA00001', 'Horizon Zero Dawn')
  const edition = have('CUSA00002', 'Horizon Zero Dawn Complete Edition')
  expect(pinned('ps4:horizon zero dawn', edition)).toEqual([edition.id])
  // The game itself counts for more than an edition of it, in either order.
  expect(pinned('ps4:horizon zero dawn', first, edition)).toEqual([first.id])
  expect(pinned('ps4:horizon zero dawn', edition, first)).toEqual([first.id])
  const changed = have('CUSA00003', 'Aloy', 'Horizon Zero Dawn', 'ps5')
  expect(pinned('ps4:horizon zero dawn', changed)).toEqual([changed.id])
  expect(pinned('ps5:aloy', changed)).toEqual([changed.id])
  // One that is still in the list keeps what is its own.
  const other = { id: 'ps4:horizon zero dawn', title: 'Horizon Zero Dawn', system: 'ps4' } as Game
  expect(pinned(other.id, edition, other)).toEqual([other.id])
})
it('counts apps as apps only where there is nothing else', () => {
  const [game, app] = [{ system: 'ps5' }, { system: 'media' }] as [Game, Game]
  expect(countOf([])).toBe('0 games')
  expect(countOf([game])).toBe('1 game')
  expect(countOf([app])).toBe('1 app')
  expect(countOf([app, app])).toBe('2 apps')
  expect(countOf([app, game])).toBe('2 games')
})

it('narrows a tab down by console and by status, and keeps the game that is open', () => {
  const game = (id: string, system: string) => ({ id, system, title: id }) as Game
  const games = [game('a', 'ps5'), game('b', 'ps4'), game('c', 'ps5')]
  const prefs = layoutSchema.parse({ progress: { a: 'Playing', b: 'Playing' } })
  const ids = (...[filter, keep]: [Parameters<typeof filterGames>[1], string?]) =>
    filterGames(games, filter, prefs, keep).map((g) => g.id)
  expect(filterGames(games, {}, prefs)).toBe(games)
  expect(ids({ system: 'ps5' })).toEqual(['a', 'c'])
  expect(ids({ status: 'Playing' })).toEqual(['a', 'b'])
  expect(ids({ system: 'ps5', status: 'Playing' })).toEqual(['a'])
  expect(ids({ status: 'None' })).toEqual(['c'])
  expect(ids({ status: 'Completed' })).toEqual([])
  expect(ids({ status: 'Completed' }, 'b')).toEqual(['b'])
})
it('says on the button when it is not as usual, and first of all that games are left out', () => {
  expect(sortSummary('Default', {})).toBe('Sort')
  expect(sortSummary('Recent', {})).toBe('Last played')
  expect(sortSummary('Recent', { system: 'ps4' })).toBe('PS4')
  expect(sortSummary('Default', { status: 'None' })).toBe('No status')
  expect(sortSummary('Recent', { system: 'ps4', status: 'None' })).toBe('Filtered')
})

it('gives one tab a view of its own, or all of them the same one', () => {
  const again = (prefs: object) => layoutSchema.parse(JSON.parse(JSON.stringify(prefs)))
  const one = again(setView(layoutSchema.parse({ views: { n64: 'List' } }), 'all', 'Bookshelf'))
  expect(viewFor(one, 'all')).toBe('Bookshelf')
  expect(viewFor(one, 'n64')).toBe('List')
  expect(viewFor(one, 'ps5')).toBe('Showcase')
  const every = again(setEveryView(one, 'Compact'))
  for (const id of ['all', 'n64', 'ps5', 'collection-1'] as const) {
    expect(viewFor(every, id)).toBe('Compact')
  }
})
it('reads files of an earlier version', () => {
  const { stats, clock, hints, description } = looks.Classic
  const old = layoutSchema.parse({
    views: { all: 'Shelf', ps5: 'Gallery' },
    browseView: 'Shelf',
    dimming: 'Strong',
    appearance: {
      preset: 'Classic',
      stats,
      clock,
      hints,
      description,
      label: true,
      logo: false,
      idle: 30,
    },
  })
  expect(old.views).toEqual({ all: 'Showcase', ps5: 'Gallery' })
  expect(old.browseView).toBe('Showcase')
  expect(old.backdrop).toBe('Game picture')
  expect(old.appearance).toMatchObject({ idle: 30, logos: true })
})

it('keeps the home default and existing preferences when one tab opts into Orbit', () => {
  expect(viewFor(defaults, 'all')).toBe('Showcase')
  const prefs = layoutSchema.parse({
    views: { all: 'Bookshelf', ps4: 'List' },
    browseView: 'Gallery',
    sorting: { ps5: 'Recent' },
    hidden: ['media'],
  })
  const saved = layoutSchema.parse(JSON.parse(JSON.stringify(setView(prefs, 'ps5', 'Orbit'))))
  expect(saved).toEqual({ ...prefs, views: { ...prefs.views, ps5: 'Orbit' } })
  expect(viewFor(saved, 'ps2')).toBe('Gallery')
})
