import { act, renderNative } from '@prosperokit/testing'
import { createElement } from 'react'
import { expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS } from '@/lib/systems'
import { navigate } from './layout'
import {
  FAR,
  GONE,
  orbitMotion,
  orbitPlaces,
  orbitRings,
  settle,
  turn,
  useOrbitMotion,
} from './orbit-motion'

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
  const [seen] = useOrbitMotion(ring.games, ring.index, 0, ring.way, false)
  ring.seen.push(seen?.position ?? 0)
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

/** Every case on the screen, by its ring and game. */
function seen(motion: ReturnType<typeof orbitMotion>, now: number) {
  const cases = new Map<string, { x: number; y: number; zoom: number; opacity: number }>()
  for (const { slot, games, position, entrance, shift } of orbitRings(motion, now))
    for (const p of orbitPlaces(games, position, entrance))
      cases.set(`${slot} ${p.game.id}`, {
        x: p.x,
        y: p.y + shift,
        zoom: p.zoom,
        opacity: p.opacity * Math.max(0, 1 - Math.abs(shift) / GONE),
      })
  return cases
}

it.each([2, 3, 4, 5, 9, 13])(
  'goes on from what is seen with %i games, whatever is pressed',
  (count) => {
    const tabs = [0, 1, 2, 3, 4, 5].map((tab) =>
      Array.from({ length: count }, (_, i) => ({ id: `${tab}-${i}`, system: 'ps5' }) as Game),
    )
    // The same presses each time, at odd moments: many come while something still moves.
    let seed = count
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * below)
    }
    const input = { games: tabs[1] ?? [], index: 0, tab: 1, way: 1, instant: false }
    const chosen = tabs.map(() => 0)
    let motion = orbitMotion(undefined, input, 0)
    let last = seen(motion, 0)
    let press = 100
    let [moved, compared] = [0, 0]
    for (let now = 4; now < 40_000; now += 4) {
      if (now >= press) {
        press = now + 40 + random([80, 300, 300, 1500][random(4)] ?? 0)
        const what = random(9)
        if (what < 4) {
          input.way = what % 2 ? 1 : -1
          chosen[input.tab] = navigate(
            'Orbit',
            chosen[input.tab] ?? 0,
            count,
            input.way > 0 ? 'right' : 'left',
          )
        } else if (what < 7) input.tab = Math.min(5, Math.max(0, input.tab + (what % 2 ? 1 : -1)))
        // Home, from however far away, and back at the first game.
        else if (what === 7 && input.tab) {
          input.tab = 0
          chosen[0] = 0
        }
        // Or else a cover was found, which makes another list of the same games.
        input.index = chosen[input.tab] ?? 0
        input.games = [...(tabs[input.tab] ?? [])]
        const before = seen(motion, now)
        motion = orbitMotion(motion, input, now)
        const after = seen(motion, now)
        for (const id of new Set([...before.keys(), ...after.keys()])) {
          const [from, to] = [before.get(id), after.get(id)]
          if (from && to) expect(to, `${id} goes on at ${now}`).toEqual(from)
          else expect((from ?? to)?.opacity, `${id} is not seen at ${now}`).toBe(0)
        }
      }
      const next = seen(motion, now)
      const away = orbitRings(motion, now).map((ring) => Math.abs(ring.shift))
      expect(Math.min(...away), `there is a ring at ${now}`).toBeLessThanOrEqual(500)
      expect(away.length).toBeLessThan(4)
      for (const [id, to] of next) {
        const from = last.get(id)
        if (!from) {
          expect(to.opacity, `${id} comes in unseen at ${now}`).toBeLessThan(0.05)
          continue
        }
        compared++
        if (from.x !== to.x || from.y !== to.y) moved++
        expect(Math.hypot(to.x - from.x, to.y - from.y), `${id} at ${now}`).toBeLessThan(200)
        expect(Math.abs(to.zoom - from.zoom), `${id} at ${now}`).toBeLessThan(0.25)
        expect(Math.abs(to.opacity - from.opacity), `${id} at ${now}`).toBeLessThan(0.7)
      }
      for (const [id, from] of last)
        if (!next.has(id)) expect(from.opacity, `${id} goes unseen at ${now}`).toBeLessThan(0.05)
      last = next
    }
    expect(moved / compared).toBeGreaterThan(0.3)
    const end = orbitRings(motion, 60_000)
    expect(end).toMatchObject([
      { games: input.games, position: input.index, entrance: 1, shift: 0 },
    ])
  },
  // Slow machines need more than the usual five seconds for so many steps.
  30_000,
)

it('never leaves the place of the ring empty when the tabs are changed very fast', () => {
  const input = { index: 0, way: 1, instant: false }
  const games = (tab: number) => [{ id: `${tab}`, system: 'ps5' }] as Game[]
  let motion = orbitMotion(undefined, { ...input, tab: 0, games: games(0) }, 0)
  for (let now = 2000; now < 4000; now += 10) {
    const tab = now <= 2500 ? (now - 2000) / 100 : 0
    if (tab && Number.isInteger(tab)) {
      const before = seen(motion, now)
      motion = orbitMotion(motion, { ...input, tab, games: games(tab) }, now)
      for (const [id, { opacity }] of seen(motion, now))
        if (!before.has(id)) expect(opacity).toBe(0)
    }
    const away = orbitRings(motion, now).map((ring) => Math.abs(ring.shift))
    expect(Math.min(...away), `at ${now}`).toBeLessThanOrEqual(500)
  }
  expect(orbitRings(motion, 4000)).toMatchObject([{ games: games(5), shift: 0 }])
})

it('shows the last game of a list at once when the others go in the middle of a turn', () => {
  const [a, b] = ['a', 'b'].map((id) => ({ id, system: 'ps5' })) as [Game, Game]
  const input = { games: [a, b], index: 0, tab: 0, way: 1, instant: false }
  let motion = orbitMotion(undefined, input, 0)
  motion = orbitMotion(motion, { ...input, index: 1 }, 2000)
  motion = orbitMotion(motion, { ...input, games: [b], index: 0 }, 2050)
  for (let now = 2050; now < 2700; now += 10)
    expect([...seen(motion, now).values()].map((p) => p.x)).toEqual([1340])
})

it('has a shadow under the chosen case and those beside it in every ring', () => {
  for (const count of [2, 3, 4, 5, 9, 13]) {
    const games = Array.from({ length: count }, (_, i) => ({ id: `${i}`, system: 'ps5' }) as Game)
    const places = orbitPlaces(games, 0)
    expect(places.filter((p) => p.distance < 2 && p.zoom <= FAR)).toEqual([])
    expect(places.filter((p) => p.distance > 2 && p.zoom > FAR)).toEqual([])
  }
})
