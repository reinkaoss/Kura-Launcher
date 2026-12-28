import { describe, expect, it } from 'vitest'
import { FACT_RULES } from './facts'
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

  it('stands a game that is really an app after the games, with its icon', () => {
    const games = build({ PPSA01234: { system: 'app' } })
    expect(games.at(-1)).toMatchObject({ id: 'PPSA01234', cover: 'http://icon', scan: false })
    expect(shelvesOf(games)).toEqual(['all', 'n64', 'media', 'app'])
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
    const games = buildGames({
      installed: [zelda, brew],
      listed,
      edits: {},
      art: () => undefined,
      found: { 'media-itemzflow': 'data://covers/never.png' },
    })
    expect(games.at(-1)?.id).toBe('ITEM00001')
    expect(byId(games, 'ITEM00001')).toMatchObject({
      system: 'media',
      installed: true,
      scan: false,
      cover: 'http://brew',
    })
  })

  it("prefers the console's own background, but not in a package with another console's game", () => {
    const [scene, file] = ['data://scenes/PPSA01234.jpg', 'data://covers/wide.jpg']
    const found = { file, logo: null, titled: true, keyed: false, sources: ART_SOURCES }
    const look = (edits: Edits, heroes = {}, has: Partial<Installed> = { scene }) => {
      const more = { installed: [{ ...zelda, ...has }], heroes }
      const { hero, titled } = byId(build(edits, more), 'PPSA01234')
      return { hero, titled }
    }
    const online = { 'ps5-legend-of-zelda-ocarina-of-time': found }
    expect(look({})).toEqual({ hero: scene, titled: false })
    expect(look({}, online)).toEqual({ hero: scene, titled: false })
    expect(look({}, online, {})).toEqual({ hero: file, titled: true })
    const moved: Edits = { PPSA01234: { system: 'n64' } }
    expect(look(moved, online)).toEqual({ hero: file, titled: true })
    expect(look(moved), 'better than none').toEqual({ hero: scene, titled: false })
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
  const facts = {
    [name]: { system: 'switch2', about: null, story: null, rules: FACT_RULES },
  } as const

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
    const text = { system: null, about: 'Found', story: 'Found online.', rules: FACT_RULES }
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

  it('asks again about a game whose text was made by older rules', () => {
    const listed: Listed[] = [{ system: 'psp', name: 'Patapon' }]
    const old = { system: null, about: 'A 2007 game', story: null, rules: 1 }
    const [game] = build({}, { installed: [], listed, facts: { 'psp-patapon': old } })
    expect(game).toMatchObject({ about: 'A 2007 game.' })
    expect(game?.ask).toBeDefined()
  })

  it('keeps the pictures of a game that is moved to another console', () => {
    const heroes = {
      'ps5-legend-of-zelda': {
        file: 'data://wide.jpg',
        logo: 'data://logo.png',
        keyed: false,
        sources: 1,
      },
    }
    const packed: Installed = { titleId: 'PPSA00009', name: 'The Legend of Zelda', system: 'ps5' }
    const more = { installed: [packed], listed: [], heroes }
    const moved = { hero: 'data://wide.jpg', logo: 'data://logo.png', titled: false }
    expect(build({ PPSA00009: { system: 'nes' } }, more)[0]).toMatchObject(moved)
    const own = { file: 'data://nes.jpg', logo: null, keyed: false, sources: 7, titled: true }
    const both = { ...more, heroes: { ...heroes, 'nes-legend-of-zelda': own } }
    expect(build({ PPSA00009: { system: 'nes' } }, both)[0]).toMatchObject({
      hero: 'data://nes.jpg',
      titled: true,
    })
  })
})
