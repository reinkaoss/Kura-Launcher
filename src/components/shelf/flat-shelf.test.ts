import { describe, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { flatPlaces } from './flat-shelf'

vi.mock('@/lib/library', () => ({ useSettings: () => ({}), useSystemLogo: () => undefined }))

const games = (count: number, system = 'ps5') =>
  Array.from({ length: count }, (_, i) => ({ id: `${i}`, title: `Game ${i}`, system })) as Game[]
const focused = (places: ReturnType<typeof flatPlaces>) => places.find((p) => p.focus)

describe('flatPlaces', () => {
  it('has nothing to place without a game in focus', () => {
    expect(flatPlaces([], 0, 'Showcase')).toEqual([])
    expect(flatPlaces(games(3), 3, 'Bookshelf')).toEqual([])
  })

  it.each([0, 5, 11])('keeps the case in focus in the middle of the showcase (%i)', (index) => {
    const place = focused(flatPlaces(games(12), index, 'Showcase'))
    expect(Math.abs((place?.left ?? 0) + (place?.width ?? 0) / 2 - 960)).toBeLessThanOrEqual(1)
    const beside = focused(flatPlaces(games(12), index, 'Showcase', 1200))
    expect(Math.abs((beside?.left ?? 0) + (beside?.width ?? 0) / 2 - 600)).toBeLessThanOrEqual(1)
  })

  it('shows spines on the bookshelf, except for the case in focus, and none over another', () => {
    const places = flatPlaces(games(60), 30, 'Bookshelf')
    expect(places.filter((p) => !p.shut)).toEqual([focused(places)])
    places.slice(1).forEach((p, i) => {
      const before = places[i]
      expect(p.left).toBeGreaterThanOrEqual((before?.left ?? 0) + (before?.width ?? 0))
    })
    expect(flatPlaces(games(60), 30, 'Showcase').some((p) => p.shut)).toBe(false)
  })

  it('starts and ends a long bookshelf at the edges, and centres a short one', () => {
    expect(flatPlaces(games(60), 0, 'Bookshelf')[0]?.left).toBe(96)
    const end = flatPlaces(games(60), 59, 'Bookshelf').at(-1)
    expect((end?.left ?? 0) + (end?.width ?? 0)).toBeCloseTo(1824, -1)
    const few = flatPlaces(games(3), 0, 'Bookshelf')
    const right = 1920 - ((few.at(-1)?.left ?? 0) + (few.at(-1)?.width ?? 0))
    expect(Math.abs((few[0]?.left ?? 0) - right)).toBeLessThanOrEqual(1)
  })

  it.each(SYSTEM_IDS)('keeps the boxes of %s below the bar at the top', (id) => {
    for (const view of ['Showcase', 'Bookshelf', 'Disc'] as const) {
      const places = flatPlaces(games(5, id), 2, view)
      expect(Math.min(...places.map((p) => p.top)), view).toBeGreaterThanOrEqual(120)
    }
  })

  it.each(SYSTEM_IDS)('has one case of %s beside the text, with room for its disc', (id) => {
    const places = flatPlaces(games(5, id), 2, 'Disc')
    expect(places.map((p) => p.game.id)).toEqual(['2'])
    const [{ left, width, scale }] = places as [(typeof places)[0]]
    expect(left).toBe(96)
    expect(left + width + ((system(id).case.disc ?? 0) * scale) / 2).toBeLessThan(856)
    expect(flatPlaces(games(5, id), 2, 'Disc', 1200), 'beside a panel').toEqual(places)
  })

  it('draws only what is on the screen', () => {
    const places = flatPlaces(games(500), 250, 'Bookshelf')
    expect(places.length).toBeLessThan(60)
    expect(places.every((p) => p.left < 1920 && p.left + p.width > 0)).toBe(true)
  })
})
