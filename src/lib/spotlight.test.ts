import { expect, it } from 'vitest'
import type { Game } from './games'
import { spotlight } from './spotlight'
import type { Stats } from './stats'

const NOW = Date.UTC(2026, 11, 29)
const DAY = 86_400_000
const game = (id: string, more: Partial<Game> = {}) =>
  ({ id, title: id, system: 'ps5', hero: `${id}.jpg`, about: `About ${id}`, ...more }) as Game
const cups = (earned: number, total: number) => ({
  earned,
  total,
  platinum: 0,
  gold: 0,
  silver: 0,
  bronze: earned,
})

it('begins with the game in focus, and goes on with those that have a picture', () => {
  const [first, ...others] = [
    game('a', { hero: undefined }),
    game('b'),
    game('c', { hero: undefined }),
    game('d', { hidden: true }),
    game('e', { system: 'media' }),
  ] as [Game, ...Game[]]
  const pages = spotlight(first, [first, ...others], () => undefined, NOW)
  expect(pages.map((p) => p.game.id)).toEqual(['a', 'b'])
  expect(pages[0]?.text).toBe('About a')
})

it('says something true about each', () => {
  const stats: Record<string, Stats> = {
    new: {},
    most: { playSeconds: 900_000, lastPlayed: NOW - 2 * DAY },
    old: { playSeconds: 90_000, lastPlayed: NOW - 90 * DAY },
    one: { playSeconds: 90_000, trophies: cups(39, 40) },
    done: { playSeconds: 90_000, trophies: cups(40, 40) },
    brief: { playSeconds: 3600 },
    none: { playSeconds: 90_000, trophies: cups(0, 0) },
    // Played on another console.
    away: { trophies: cups(40, 40) },
    near: { trophies: cups(39, 40) },
    some: { trophies: cups(3, 40) },
    untouched: { trophies: cups(0, 40) },
  }
  const games = Object.keys(stats).map((id) => game(id))
  const pages = spotlight(games[0] as Game, games, (g) => stats[g.id], NOW)
  const says = Object.fromEntries(pages.map((p) => [p.game.id, `${p.title}. ${p.text}`]))
  expect(says).toEqual({
    new: 'Not started yet. About new',
    most: 'Your most played game. 250 h so far. Last played: 2 days ago.',
    old: 'It has been a while. 25 h so far. Last played: 30/09/2026.',
    one: 'One trophy to go. 39 of 40 after 25 h.',
    done: 'All trophies earned. 40 of them, in 25 h.',
    brief: 'Only just begun. 1 h so far.',
    none: 'Pick up where you left off. 25 h so far.',
    away: 'All trophies earned. 40 of them.',
    near: 'One trophy to go. 39 of 40.',
    some: 'How about this one?. About some',
    untouched: 'Not started yet. About untouched',
  })
})

it('changes the reason from one to the next, and ends after a dozen', () => {
  const games = Array.from({ length: 40 }, (_, i) => game(`${i}`))
  const statsOf = (g: Game) => (Number(g.id) < 20 ? {} : { playSeconds: 3600 })
  const pages = spotlight(games[0] as Game, games, statsOf, NOW)
  expect(pages).toHaveLength(12)
  expect(new Set(pages.map((p) => p.game.id)).size).toBe(12)
  for (const [i, page] of pages.entries())
    if (i > 1) expect(page.title).not.toBe(pages[i - 1]?.title)
})
