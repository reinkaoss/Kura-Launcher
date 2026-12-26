import { describe, expect, it } from 'vitest'
import { buildGames, type Listed } from './games'
import { searchGames } from './search'
import type { SystemId } from './systems'

const list = (system: SystemId, ...names: string[]): Listed[] =>
  names.map((name) => ({ name, system }))

const games = buildGames({
  installed: [],
  listed: [
    ...list('ps5', 'God of War Ragnarök', 'Astro Bot', "Marvel's Spider-Man 2", 'Persona 5 Royal'),
    ...list('ps4', 'Bloodborne', 'The Last of Us Part II', 'The Witcher 3: Wild Hunt'),
    ...list('ps1', 'Final Fantasy VII', 'Final Fantasy VIII'),
    ...list('n64', 'Super Mario 64', 'Legend of Zelda, The - Ocarina of Time'),
    ...list('snes', 'Super Metroid', 'Street Fighter II'),
    ...list('switch', 'Super Mario Odyssey', 'Splatoon 2'),
    ...list('switch2', 'Mario Kart World', 'The Legend of Zelda: Breath of the Wild'),
  ],
  stock: [{ id: 'NPXS40008', name: 'Settings', starts: false }],
  edits: {},
  art: () => undefined,
})
const find = (text: string) => searchGames(games, text).map((g) => g.title)

describe('search', () => {
  it('shows everything, in shelf order, when nothing is typed', () => {
    expect(searchGames(games, '')).toBe(games)
    expect(searchGames(games, '  ')).toBe(games)
  })

  it('puts the best fit first: exact, start, start of a word, anywhere', () => {
    const named = buildGames({
      installed: [],
      listed: list('ps5', 'Afterburner', 'The Burning Road', 'Burn', 'Burnout', 'Slow Burn'),
      edits: {},
      art: () => undefined,
    })
    expect(searchGames(named, 'burn').map((g) => g.title)).toEqual([
      'Burn',
      'The Burning Road',
      'Burnout',
      'Slow Burn',
      'Afterburner',
    ])
  })

  it('puts a title before one that only has the same number', () => {
    const named = buildGames({
      installed: [],
      listed: list('nes', 'Mega Man 10', 'Mega Man X', 'Mega Man X4'),
      edits: {},
      art: () => undefined,
    })
    const first = (text: string) => searchGames(named, text)[0]?.title
    expect(first('mega man x')).toBe('Mega Man X')
    expect(first('mega man 10')).toBe('Mega Man 10')
  })

  it('does not mind case, accents, punctuation, spaces or articles', () => {
    expect(find('RAGNAROK')).toEqual(['God of War Ragnarök'])
    expect(find('spiderman')).toEqual(["Marvel's Spider-Man 2"])
    expect(find('spider man')).toEqual(["Marvel's Spider-Man 2"])
    expect(find('spiderman marvel'), 'beside another word').toEqual(["Marvel's Spider-Man 2"])
    expect(find('marvels')).toEqual(["Marvel's Spider-Man 2"])
    expect(find('last of us')).toEqual(['The Last of Us Part II'])
    expect(find('the last of us')).toEqual(['The Last of Us Part II'])
    expect(find('legend of zelda: ocarina')).toEqual(['The Legend of Zelda: Ocarina of Time'])
    expect(find('zelda wild')).toEqual(['The Legend of Zelda: Breath of the Wild'])
  })

  it('looks for an article when that is all there is', () => {
    expect(find('the').slice(0, 4)).toEqual([
      'The Last of Us Part II',
      'The Legend of Zelda: Breath of the Wild',
      'The Legend of Zelda: Ocarina of Time',
      'The Witcher 3: Wild Hunt',
    ])
    expect(find('a')).toEqual(['Astro Bot'])
  })

  it('reads roman numerals and digits as the same number', () => {
    expect(find('final fantasy 7')).toEqual(['Final Fantasy VII'])
    expect(find('fantasy 8')).toEqual(['Final Fantasy VIII'])
    expect(find('final fantasy vii')).toEqual(['Final Fantasy VII', 'Final Fantasy VIII'])
    expect(find('street fighter 2')).toEqual(['Street Fighter II'])
    expect(find('persona v')).toEqual(['Persona 5 Royal'])
    expect(find('last of us 2')).toEqual(['The Last of Us Part II'])
  })

  it('finds the games of a system by its name', () => {
    expect(find('ps4')).toEqual([
      'Bloodborne',
      'The Last of Us Part II',
      'The Witcher 3: Wild Hunt',
    ])
    expect(find('Switch')).toEqual([
      'The Legend of Zelda: Breath of the Wild',
      'Mario Kart World',
      'Splatoon 2',
      'Super Mario Odyssey',
    ])
    expect(find('switch 2')).toEqual([
      'The Legend of Zelda: Breath of the Wild',
      'Mario Kart World',
    ])
    expect(find('nintendo 64')).toEqual(find('n64'))
    expect(find('ps1')).toEqual(['Final Fantasy VII', 'Final Fantasy VIII'])
    expect(find('playstation'), 'every PlayStation').toHaveLength(9)
    const vita = buildGames({
      installed: [],
      listed: [...list('vita', 'Gravity Rush'), ...list('psp', 'Patapon')],
      edits: {},
      art: () => undefined,
    })
    expect(searchGames(vita, 'ps vita').map((g) => g.title)).toEqual(['Gravity Rush'])
    expect(find('super'), 'titles, not all of Super Nintendo').not.toContain('Street Fighter II')
  })

  it('takes a title and a system together', () => {
    expect(find('mario n64')).toEqual(['Super Mario 64'])
    expect(find('spiderman ps5')).toEqual(["Marvel's Spider-Man 2"])
    expect(find('zelda switch')).toEqual(['The Legend of Zelda: Breath of the Wild'])
  })

  it('forgives one typo in a longer word, when nothing is spelled that way', () => {
    expect(find('bloodbrone'), 'swapped').toEqual(['Bloodborne'])
    expect(find('ragnorok'), 'changed').toEqual(['God of War Ragnarök'])
    expect(find('spatoon'), 'left out').toEqual(['Splatoon 2'])
    expect(find('metrroid'), 'added').toEqual(['Super Metroid'])
    expect(find('god of war ragnorok')).toEqual(['God of War Ragnarök'])
    expect(find('spyderman'), 'in two words typed as one').toEqual(["Marvel's Spider-Man 2"])
    expect(find('blodbrone'), 'two typos').toEqual([])
    expect(find('asto'), 'too short').toEqual([])
    expect(find('switch'), 'close to Witcher').not.toContain('The Witcher 3: Wild Hunt')
  })

  it('finds nothing for what is not there', () => {
    expect(find('halo')).toEqual([])
    expect(find('!!!')).toEqual([])
    expect(searchGames([], 'mario')).toEqual([])
  })
})
