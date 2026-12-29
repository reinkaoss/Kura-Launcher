import { act, renderNative } from '@prosperokit/testing'
import { createElement } from 'react'
import { expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS } from '@/lib/systems'
import { navigate } from './layout'
import { orbitPlaces, settle, turn, useOrbitMotion } from './orbit-motion'

vi.mock('@/lib/library', () => ({ useSettings: () => ({}), useSystemLogo: () => undefined }))

it.each([0, 1, 2, 3, 4, 5, 12, 13, 14, 500])(
  'draws distinct cases in depth order for %i games',
  (count) => {
    const games = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      system: SYSTEM_IDS[i % SYSTEM_IDS.length],
    })) as Game[]
    const places = orbitPlaces(games, count - 1)
    expect(places).toHaveLength(Math.min(count, 13))
    expect(new Set(places.map((p) => p.game.id)).size).toBe(places.length)
    expect(places.at(-1)?.game).toBe(games.at(-1))
    for (const p of places) {
      if (p.distance <= 1) expect(p.x - (p.width * p.zoom) / 2).toBeGreaterThan(640)
      if (p.distance <= 1) expect(p.x + (p.width * p.zoom) / 2).toBeLessThanOrEqual(1920)
    }
  },
)
const ring = { games: [] as Game[], index: 0, way: 1, seen: [] as number[] }
function Probe() {
  ring.seen.push(useOrbitMotion(ring.games, ring.index, 0, ring.way, false).position)
  return null
}

/** Turns a ring by `steps` that come 80 ms apart, as a held button does. */
async function turned(count: number, way: 1 | -1, steps: number) {
  vi.useFakeTimers()
  const games = Array.from({ length: count }, (_, i) => ({ id: String(i), system: 'ps5' }))
  Object.assign(ring, { games, index: 0, way, seen: [] })
  const view = renderNative(createElement(Probe))
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  await wait(1000)
  ring.seen = []
  for (let i = 0; i < steps; i++) {
    ring.index = navigate('Orbit', ring.index, count, way > 0 ? 'right' : 'left')
    await act(async () => view.rerender(createElement(Probe)))
    await wait(40)
    // A cover comes in meanwhile.
    ring.games = [...ring.games]
    await act(async () => view.rerender(createElement(Probe)))
    await wait(40)
  }
  const moving = [...ring.seen]
  await wait(1000)
  view.unmount()
  vi.useRealTimers()
  return { moving, end: ring.seen.at(-1), index: ring.index }
}

it.each([2, 3, 4, 5, 6, 7, 8, 24])('turns %i games the way of the button only', async (count) => {
  for (const way of [1, -1] as const) {
    const { moving, end, index } = await turned(count, way, 20)
    for (let i = 1; i < moving.length; i++) {
      const by = ((moving[i] ?? 0) - (moving[i - 1] ?? 0)) * way
      expect(by).toBeGreaterThanOrEqual(0)
      expect(by, 'and never jumps').toBeLessThan(0.9)
    }
    expect(moving.at(-1)).not.toBe(index)
    expect(end).toBe(index)
  }
})

it('handles empty rings and wraps on both ends', () => {
  expect(navigate('Orbit', 0, 0, 'left')).toBe(0)
  expect(navigate('Orbit', 0, 7, 'left')).toBe(6)
  expect(navigate('Orbit', 6, 7, 'right')).toBe(0)
  expect(navigate('Orbit', 0, 1, 'right')).toBe(0)
})

it('sends the far cases the other way and passes focus near 120 ms', () => {
  const games = Array.from({ length: 24 }, (_, i) => ({ id: String(i), system: 'ps5' })) as Game[]
  const at = (t: number, i: number) =>
    orbitPlaces(games, settle(t / 560)).find((p) => p.game === games[i])
  expect(at(120, 0)?.x).toBeLessThan(at(0, 0)?.x ?? 0)
  expect(at(120, 0)?.y).toBeGreaterThan(at(0, 0)?.y ?? 0)
  expect(at(120, 1)?.zoom).toBeGreaterThan(at(0, 1)?.zoom ?? 0)
  expect(at(120, 4)?.x).toBeGreaterThan(at(0, 4)?.x ?? 0)
  expect(at(560, 1)?.zoom).toBe(1)
  expect(turn(23, 0, 24)).toBe(1)
  expect(turn(0.4, 0, 24)).toBeCloseTo(-0.4)
})

it.each([2, 3, 4, 5, 12, 13, 24])(
  'keeps %i games continuous across the front and the wrap',
  (count) => {
    const games = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      system: 'ps5',
    })) as Game[]
    let last = orbitPlaces(games, count - 1)
    for (let i = 1; i <= 50; i++) {
      const places = orbitPlaces(games, count - 1 + i / 50)
      for (const p of places) {
        const old = last.find((q) => p.game === q.game)
        if (old) expect(Math.abs(p.x - old.x)).toBeLessThan(70)
        expect(p.opacity).toBeGreaterThanOrEqual(0)
        expect(p.opacity).toBeLessThanOrEqual(1)
      }
      last = places
    }
    expect(last.at(-1)?.game).toBe(games[0])
  },
)

it('keeps the case bases on the same guide across formats, turns and the wrap', () => {
  const games = SYSTEM_IDS.map((system, i) => ({ id: String(i), system })) as Game[]
  for (let i = 0; i < games.length; i++) {
    for (const fraction of [0, 0.25, 0.5, 0.75]) {
      for (const p of orbitPlaces(games, i + fraction)) {
        const base = p.y + (p.height * p.zoom) / 2
        const radius = ((p.x - 1340) / 940) ** 2 + ((base - 606) / 197) ** 2
        expect(radius).toBeCloseTo(1, 7)
        if (p.distance === 0) {
          expect(p.x).toBe(1340)
          expect(base).toBe(803)
        }
      }
    }
  }
})
