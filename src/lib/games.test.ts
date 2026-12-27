import { describe, expect, it } from 'vitest'
import {
  buildGames,
  type Edits,
  type Installed,
  type Listed,
  mergeEdit,
  shelvesOf,
  systemOf,
} from './games'
import { ART_SOURCES, isSettled } from './heroes'

const zelda: Installed = {
  titleId: 'PPSA01234',
  name: 'The Legend of Zelda: Ocarina of Time',
  system: 'ps5',
  icon: 'http://icon',
}
const listed: Listed[] = [
  { name: 'Legend of Zelda, The - Ocarina of Time', about: 'Save Hyrule.', system: 'n64' },
  { name: 'Super Mario 64', system: 'n64' },
]
const build = (edits: Edits = {}, more = {}) =>
  buildGames({ installed: [zelda], listed, edits, art: () => undefined, ...more })
const byId = (games: ReturnType<typeof build>, id: string) => {
  const game = games.find((g) => g.id === id)
  if (!game) throw new Error(`${id} is not on the shelf`)
  return game
}

describe('games', () => {
  it('moves a wrongly detected game, once, to the system it is from', () => {
    const before = build()
    expect(byId(before, 'PPSA01234').system).toBe('ps5')
    expect(before).toHaveLength(3)

    const edits = mergeEdit({}, byId(before, 'PPSA01234'), { system: 'n64' })
    const after = build(edits, {
      found: { 'n64-legend-of-zelda-ocarina-of-time': 'data://covers/zelda.png' },
    })
    const moved = byId(after, 'PPSA01234')
    expect(moved).toMatchObject({
      system: 'n64',
      installed: true,
      edited: true,
      about: 'Save Hyrule.',
      cover: 'data://covers/zelda.png',
      detected: { system: 'ps5' },
    })
    expect(after, 'the listed copy gives way').toHaveLength(2)
    expect(shelvesOf(after), 'Media is always there').toEqual(['all', 'n64', 'media'])
  })

  it('keeps the listed copy away, and its line, when the installed one is renamed', () => {
    const mario: Installed = { titleId: 'PPSA05678', name: 'Super Mario 64', system: 'n64' }
    const more = { installed: [mario], listed: [{ ...listed[1], about: 'It is me.' }] }
    const games = build({ PPSA05678: { title: 'Mario' } }, more)
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({ title: 'Mario', about: 'It is me.' })
  })

  it('forgets a change that matches what was detected', () => {
    const game = byId(build(), 'PPSA01234')
    const edits = mergeEdit({}, game, { system: 'n64', title: 'Zelda' })
    expect(mergeEdit(edits, game, { system: 'ps5', title: ' ' })).toEqual({})
    expect(mergeEdit(edits, game, { hidden: true })[game.id]).toEqual({
      system: 'n64',
      title: 'Zelda',
      hidden: true,
    })
  })

  it('prefers a chosen cover, then a found one, then the console icon', () => {
    const name = 'ps5-legend-of-zelda-ocarina-of-time'
    const cover = (edits: Edits, found = {}) => byId(build(edits, { found }), 'PPSA01234').cover
    expect(cover({})).toBe('http://icon')
    expect(cover({}, { [name]: null })).toBe('http://icon')
    expect(cover({}, { [name]: 'data://b.jpg' })).toBe('data://b.jpg')
    expect(cover({ PPSA01234: { cover: 'data://c.jpg' } }, { [name]: 'data://b.jpg' })).toBe(
      'data://c.jpg',
    )
    expect(cover({ PPSA01234: { cover: 'plain' } })).toBeUndefined()
  })

  it('stands what comes with the console after the games, in its own order', () => {
    const stock = [
      { id: 'NPXS40047', name: 'PlayStation Store', icon: 'apps/store.png', starts: false },
      { id: 'NPXS40074', name: 'Remote Play', icon: 'apps/remote.png', starts: true },
      { id: 'NPXS40008', name: 'Settings', starts: false },
    ]
    const games = build({}, { stock })
    expect(games.map((g) => g.id).slice(-3)).toEqual(['NPXS40047', 'NPXS40074', 'NPXS40008'])
    expect(shelvesOf(games)).toEqual(['all', 'ps5', 'n64', 'media', 'app'])
    expect(byId(games, 'NPXS40047')).toMatchObject({
      system: 'app',
      stock: true,
      installed: false,
      scan: false,
      cover: 'apps/store.png',
    })
    expect(byId(games, 'NPXS40074').installed).toBe(true)
    expect(byId(games, 'NPXS40008').cover, 'a printed title when nothing was drawn').toBeUndefined()
    expect(byId(games, 'PPSA01234')).toMatchObject({ stock: false, installed: true })
    expect(games.find((g) => g.title === 'Super Mario 64')?.installed).toBe(false)
  })

  it("lets a game that is really an app join the apps, behind the console's own", () => {
    const stock = [{ id: 'NPXS40008', name: 'Settings', starts: false }]
    const games = build({ PPSA01234: { system: 'app' } }, { stock })
    expect(games.map((g) => g.id).slice(-2)).toEqual(['NPXS40008', 'PPSA01234'])
    expect(byId(games, 'PPSA01234')).toMatchObject({ cover: 'http://icon', scan: false })
    const hidden = build({ NPXS40008: { hidden: true } }, { stock })
    expect(byId(hidden, 'NPXS40008').hidden).toBe(true)
  })

  it('puts what is not a retail game under Media, as a tile after the games', () => {
    expect(systemOf('PPSA01234', 'unknown')).toBe('ps5')
    expect(systemOf('CUSA00207', 'unknown')).toBe('ps4')
    expect(systemOf('CUSA00207', 'ps5'), 'the console knows best').toBe('ps5')
    expect(systemOf('ITEM00001', 'ps4')).toBe('media')
    expect(systemOf('LAPY20001', 'unknown')).toBe('media')

    const brew: Installed = {
      titleId: 'ITEM00001',
      name: 'Itemzflow',
      system: systemOf('ITEM00001', 'ps4'),
      icon: 'http://brew',
    }
    const stock = [{ id: 'NPXS40008', name: 'Settings', starts: false }]
    const games = buildGames({
      installed: [zelda, brew],
      listed,
      stock,
      edits: {},
      art: () => undefined,
      found: { 'media-itemzflow': 'data://covers/never.png' },
    })
    expect(games.map((g) => g.id).slice(-2)).toEqual(['ITEM00001', 'NPXS40008'])
    expect(byId(games, 'ITEM00001')).toMatchObject({
      system: 'media',
      installed: true,
      scan: false,
      cover: 'http://brew',
    })
  })

  it('asks again for a wide picture only when a key could help', () => {
    const now = { logo: 'data://a-logo.png', sources: ART_SOURCES }
    expect(isSettled({ ...now, file: null, keyed: false }, '')).toBe(true)
    expect(isSettled({ ...now, file: null, keyed: false }, 'key')).toBe(false)
    expect(isSettled({ ...now, file: null, keyed: true }, 'key')).toBe(true)
    expect(isSettled({ ...now, file: 'data://a.jpg', keyed: false }, 'key')).toBe(true)
    expect(isSettled({ ...now, file: 'data://a.jpg', logo: null, keyed: false }, 'key')).toBe(false)
  })
})

describe('what was found out online', () => {
  const name = 'ps5-legend-of-zelda-ocarina-of-time'
  const facts = { [name]: { system: 'switch2', about: null, story: null } } as const

  it('asks about a package until it is known what is in it', () => {
    expect(byId(build(), 'PPSA01234').ask).toEqual({ name, system: 'ps5', title: zelda.name })
    expect(byId(build({}, { facts }), 'PPSA01234').ask).toBeUndefined()
  })

  it('puts a package under the system its game is from', () => {
    const game = byId(build({}, { facts }), 'PPSA01234')
    expect(game).toMatchObject({ system: 'switch2', installed: true, edited: false })
    expect(game.art).toBe('switch2-legend-of-zelda-ocarina-of-time')
  })

  it('leaves the last word to the player, also after another change', () => {
    const guessed = byId(build({}, { facts }), 'PPSA01234')
    let edits = mergeEdit({}, guessed, { system: 'ps5' })
    const chosen = byId(build(edits, { facts }), 'PPSA01234')
    expect(chosen.system).toBe('ps5')
    edits = mergeEdit(edits, chosen, { hidden: true })
    expect(byId(build(edits, { facts }), 'PPSA01234').system).toBe('ps5')
    // Going back to the guess is no change at all.
    expect(mergeEdit({}, guessed, { system: 'switch2' })).toEqual({})
  })

  it('never moves a game that the player listed', () => {
    const games = build({}, { installed: [], listed: [{ name: zelda.name, system: 'ps5' }], facts })
    expect(games.map((g) => g.system)).toEqual(['ps5'])
  })

  it('uses a text from the internet only for a game without one of its own', () => {
    const text = { system: null, about: 'Found.', story: 'Found online.' }
    const listed: Listed[] = [
      { name: 'Super Mario 64', system: 'n64' },
      { name: 'Patapon', system: 'psp' },
    ]
    const more = { listed, facts: { 'n64-super-mario-64': text, 'psp-patapon': text } }
    const games = build({}, { installed: [], ...more })
    expect(byId(games, 'psp:patapon')).toMatchObject({ about: 'Found.', story: 'Found online.' })
    expect(byId(games, 'n64:super mario 64').about).toMatch(/Peach/)
    expect(byId(build({}, { installed: [], listed }), 'n64:super mario 64').ask).toBeUndefined()
    expect(byId(build({}, { installed: [], listed }), 'psp:patapon').ask).toBeDefined()
  })
})
