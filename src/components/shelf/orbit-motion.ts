import { useEffect, useReducer, useState } from 'react'
import type { Game } from '@/lib/games'
import { system } from '@/lib/systems'

const limit = 13
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const wrap = (i: number, n: number) => ((i % n) + n) % n

/** Keep the position continuous when crossing the last case or reversing mid-turn. */
export function turn(from: number, to: number, count: number) {
  if (count < 2) return 0
  const delta = to - from
  return delta - Math.round(delta / count) * count
}

export const settle = (t: number) => 1 - (1 - clamp(t)) ** 3
const smooth = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))

// Centre and radii of the middle guide in orbit.png, in design pixels.
const track = { x: 1340, y: 606, rx: 940, ry: 197 }

const leftNear = Math.asin((818 - track.x) / track.rx)
const rightNear = Math.asin((1788 - track.x) / track.rx)
const lap = 2 * Math.PI

/** When only one case crosses the back, fixed angular speed makes it race
 * across the middle. Sample by projected distance, including the two bends. */
function backPath(start: number, end: number) {
  const length = [0]
  const steps = 160
  let total = 0
  for (let i = 1; i <= steps; i++) {
    total += Math.max(0.21, Math.abs(Math.cos(mix(start, end, (i - 0.5) / steps))))
    length.push(total)
  }
  return (progress: number) => {
    const target = clamp(progress) * total
    const i = length.findIndex((v) => v >= target)
    if (i < 1) return start
    const before = length[i - 1] ?? 0
    const after = length[i] ?? total
    return mix(start, end, (i - 1 + (target - before) / (after - before)) / steps)
  }
}
const pair = backPath(0, rightNear - lap)
const sparse = backPath(leftNear, rightNear - lap)
const leftBend = -1.06
const rightBend = 0.85
const back = backPath(leftBend, rightBend - lap)

function phase(offset: number, count: number) {
  const d = Math.abs(offset)
  const left = offset < 0
  const near = left ? leftNear : rightNear
  if (count === 2 && left) return pair(d)
  if (d <= 1) return near * d
  if (count < 5) return sparse((left ? d - 1 : count - d - 1) / (count - 2))
  if (d <= 2) return mix(near, left ? leftBend : rightBend, d - 1)
  const span = count - 4
  const u = left ? d - 2 : count - d - 2
  if (span < 3) return back(u / span)
  const rearLeft = -Math.PI + 0.98
  const rearRight = -Math.PI - 0.58
  if (u < 1) return mix(leftBend, rearLeft, u)
  if (u > span - 1) return mix(rearRight, rightBend - lap, u - span + 1)
  return mix(rearLeft, rearRight, (u - 1) / (span - 2))
}

function project(offset: number, count: number) {
  const angle = phase(offset, count)
  const depth = Math.cos(angle)
  const x = track.x + track.rx * Math.sin(angle)
  const base = track.y + track.ry * depth
  const near = angle < 0 && angle > -Math.PI ? leftNear : rightNear
  const shoulder = Math.cos(near)
  const front = clamp(1 - Math.acos(clamp(depth)) / Math.abs(near))
  const zoom = mix(0.25, 0.53, clamp((depth + 1) / (shoulder + 1))) + 0.47 * front ** 1.45
  const opacity = 0.09 + 0.91 * smooth((x - 440) / 315)
  return { x, base, zoom, opacity, light: mix(0.58, 1, smooth(depth)), tilt: Math.sin(angle) * 4 }
}

/** A case that is smaller than this is at the back, where no shadow shows. The two beside the
 * chosen one rest at 0.53, and the next ones pass this where they are faint or off the screen. */
export const FAR = 0.47

/** Where the case of a place comes from as the ring opens, and how far it has come. The first two
 * are there at once; the others come out of the distance, the nearest ones last. */
function arrival(offset: number, count: number, entrance: number) {
  const i = wrap(offset, count)
  if (i < 2) {
    const way = settle(entrance / 0.8)
    return { x: 960 + 565 * i, base: 765 + 7 * i, zoom: 1 - 0.24 * i, opacity: 1, way }
  }
  const distance = Math.min(i, count - i)
  const way = settle((entrance - 0.36 - Math.max(0, 5 - distance) * 0.055) / 0.36)
  return { x: 1490, base: 365, zoom: 0.22, opacity: way, way }
}

/** A fractional position rotates every case together. The seam for large libraries
 * stays behind the selected cover, so the visible arc stays bounded. */
export function orbitPlaces(games: Game[], position: number, entrance = 1) {
  const count = Math.min(limit, games.length)
  if (!count) return []
  const centre = Math.round(position)
  const start = -Math.floor((count - 1) / 2)
  return Array.from({ length: count }, (_, i) => {
    const slot = centre + start + i
    const game = games[wrap(slot, games.length)] as Game
    let offset = slot - position
    if (offset > count / 2) offset -= count
    if (offset < -count / 2) offset += count
    const distance = Math.abs(offset)
    const { w, h } = system(game.system).case
    const scale = Math.min(592 / h, 480 / w)
    const width = Math.round(w * scale)
    const height = Math.round(h * scale)
    const point = project(offset, count)
    // Between two places in a ring that turns while it opens, it is between their ways in as well.
    const before = arrival(Math.floor(offset), count, entrance)
    const after = arrival(Math.ceil(offset), count, entrance)
    const from = (what: keyof typeof before) =>
      mix(before[what], after[what], offset - Math.floor(offset))
    const x = mix(from('x'), point.x, from('way'))
    const zoom = mix(from('zoom'), point.zoom, from('way'))
    // The bottom centre rides the guide even on short, landscape boxes.
    const y = mix(from('base'), point.base, from('way')) - (height * zoom) / 2
    const opacity = point.opacity * from('opacity')
    // Darker at the back, not seen through: that would take a layer of its own for each case.
    const dark = 1 - (1 - Math.min(0.3, distance * 0.23)) * point.light
    return { game, distance, x, y, zoom, width, height, scale, opacity, dark, tilt: point.tilt }
  }).sort((a, b) => a.zoom - b.zoom)
}

/** From one value to another. `start` may still be to come. */
interface Move {
  from: number
  to: number
  start: number
}
/** Milliseconds. The film holds still for a moment, as a wheel does before it gives. */
const LAST = { turn: 560, open: 840, slide: 650, hold: 40 } as const
/** After this long a ring rests again: in the same tab, and in another one. */
export const RESTS = { turn: LAST.turn, slide: LAST.hold + LAST.slide } as const

const moves = (move: Move | undefined, last: number, now: number): move is Move =>
  move !== undefined && now < move.start + last
const between = ({ from, to, start }: Move, last: number, now: number) =>
  mix(from, to, settle((now - start) / last))

/** The ring of one tab. It turns and opens by itself, and has its place on a film of rings. */
interface Ring {
  tab: number
  games: Game[]
  /** Each cover that is found makes another list, but of the same games. */
  ids: string
  index: number
  /** No other ring has the same. The one of a tab may be there twice, on its way out and in. */
  slot: number
  /** `to` counts on past the last game, so that a held button never makes the ring swing back. */
  turn?: Move
  /** When it began to open. */
  opened?: number
}
interface Motion {
  /** The one of the chosen tab is the last. */
  rings: Ring[]
  /** Which place on the film is seen. */
  slide?: Move
  instant: boolean
}

/** A ring that is this far from its place is gone. In design pixels, as its shift. */
export const GONE = 960
const APART = 1000

const position = ({ index, turn }: Ring, now: number) =>
  moves(turn, LAST.turn, now) ? between(turn, LAST.turn, now) : index
const place = ({ rings, slide }: Motion, now: number) =>
  moves(slide, LAST.slide, now) ? between(slide, LAST.slide, now) : (rings.at(-1)?.slot ?? 0)
const opens = ({ opened }: Ring, now: number) => opened !== undefined && now < opened + LAST.open

/** The rings that are seen at this moment. The one of the chosen tab is the last. */
export function orbitRings(motion: Motion, now: number) {
  const at = place(motion, now)
  const chosen = motion.rings.at(-1)
  return motion.rings
    .map((ring) => ({
      slot: ring.slot,
      games: ring.games,
      position: position(ring, now),
      entrance: opens(ring, now) ? (now - (ring.opened ?? 0)) / LAST.open : 1,
      shift: (ring.slot - at) * APART,
    }))
    .filter(({ slot, shift }) => slot === chosen?.slot || Math.abs(shift) < GONE)
}

interface Input {
  games: Game[]
  index: number
  tab: number
  /** 1 for Right and -1 for Left: with two games the index does not tell. */
  way: number
  /** Nothing moves. */
  instant: boolean
}

/** What moves from `now` on. It starts from what is seen, whatever was still moving. */
export function orbitMotion(motion: Motion | undefined, input: Input, now: number): Motion {
  const { games, index, tab, way, instant } = input
  const fresh = { tab, games, ids: games.map((game) => game.id).join(' '), index }
  const last = motion?.rings.at(-1)
  if (!motion || !last || instant) {
    const opened = instant || !games.length ? undefined : now
    // The same ring as before: its cases would be made anew just as a panel opens.
    return { rings: [{ ...fresh, slot: last?.slot ?? 0, opened }], instant }
  }
  if (last.tab !== tab) {
    const from = place(motion, now)
    // One that has not come into view yet is left out, and the next takes its place.
    const kept = motion.rings.filter((ring) => Math.abs(ring.slot - from) * APART < GONE)
    const back = kept.find((r) => r.tab === tab && r.ids === fresh.ids && r.index === index)
    let slot = back?.slot ?? last.slot
    // From a tab far away it is one place too, but none that another ring has.
    while (!back && kept.some((ring) => ring.slot === slot)) slot += Math.sign(tab - last.tab)
    const start = moves(motion.slide, LAST.slide, now) ? now : now + LAST.hold
    return {
      rings: [
        ...kept.filter((ring) => ring !== back),
        back ? { ...back, games } : { ...fresh, slot },
      ],
      slide: { from, to: slot, start },
      instant,
    }
  }
  const ring: Ring = { ...last, ...fresh }
  if (!last.games.length && games.length) ring.opened = now
  const goal = moves(last.turn, LAST.turn, now) ? last.turn.to : last.index
  const step = turn(last.index, index, games.length)
  if (last.ids !== ring.ids) {
    // Others stand around the chosen game now. A turn goes on, to where that one is in the list.
    // One alone has no place to come from.
    if (games.length < 2) ring.turn = undefined
    else if (last.turn) ring.turn = { ...last.turn, from: last.turn.from + index - goal, to: index }
  } else if (Math.abs(step) === 1) {
    const to = goal + (games.length === 2 ? way : step)
    ring.turn = { from: position(last, now), to, start: now }
  } else if (step) ring.turn = undefined
  return { ...motion, rings: [...motion.rings.slice(0, -1), ring], instant }
}

/** A clock that nobody sets, or what has long come to rest would move again. */
const clock = () => performance.now()

/** The rings to draw. Ticks only while something moves. */
export function useOrbitMotion(
  games: Game[],
  index: number,
  tab: number,
  way: number,
  instant: boolean,
) {
  const input = { games, index, tab, way, instant }
  const [kept, setMotion] = useState(() => orbitMotion(undefined, input, clock()))
  const [, tick] = useReducer((n: number) => n + 1, 0)
  let motion = kept
  const last = motion.rings.at(-1)
  // Not in an effect: the first picture after a press would show where it all ends.
  if (
    last?.games !== games ||
    last.index !== index ||
    last.tab !== tab ||
    motion.instant !== instant
  ) {
    motion = orbitMotion(motion, input, clock())
    setMotion(motion)
  }
  useEffect(() => {
    const end = Math.max(
      (motion.slide?.start ?? 0) + LAST.slide,
      ...motion.rings.map(({ turn, opened }) =>
        Math.max((turn?.start ?? 0) + LAST.turn, (opened ?? 0) + LAST.open),
      ),
    )
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      if (clock() < end)
        timer = setTimeout(() => {
          tick()
          next()
        }, 16)
    }
    next()
    return () => clearTimeout(timer)
  }, [motion])
  return orbitRings(motion, clock())
}
