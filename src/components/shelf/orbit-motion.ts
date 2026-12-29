import { useLayoutEffect, useMemo, useRef, useState } from 'react'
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
  const opacity = mix(0.58, 1, smooth(depth)) * (0.09 + 0.91 * smooth((x - 440) / 315))
  return { x, base, zoom, opacity, tilt: Math.sin(angle) * 4 }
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
    const front = offset === 0 || offset === 1
    const fan = front
      ? settle(entrance / 0.8)
      : settle((entrance - 0.36 - Math.max(0, 5 - distance) * 0.055) / 0.36)
    const x = mix(front ? 960 + 565 * offset : 1490, point.x, fan)
    const zoom = mix(front ? 1 - 0.24 * offset : 0.22, point.zoom, fan)
    // The bottom centre rides the guide even on short, landscape boxes.
    const base = mix(front ? 765 + 7 * offset : 365, point.base, fan)
    const y = base - (height * zoom) / 2
    const opacity = point.opacity * (front ? 1 : fan)
    return { game, distance, x, y, zoom, width, height, scale, opacity, tilt: point.tilt }
  }).sort((a, b) => a.zoom - b.zoom)
}

interface Ring {
  games: Game[]
  index: number
  tab: number
}
interface Frame {
  position: number
  entrance: number
  shift: number
  previous?: Ring
}

/** Tick only while moving. Each new input starts at the last drawn position. */
export function useOrbitMotion(
  games: Game[],
  index: number,
  tab: number,
  way: number,
  instant: boolean,
) {
  const last = useRef<Ring>({ games: [], index, tab })
  /** Where the ring is turning to. It counts on past the last game, so that a held button never
   * makes it swing back. */
  const goal = useRef(index)
  // A cover or a background that comes in makes another list of the same games.
  const ids = useMemo(() => games.map((game) => game.id).join(' '), [games])
  const now = useRef({ games, way })
  now.current = { games, way }
  const [frame, setFrame] = useState<Frame>({
    position: index,
    entrance: instant ? 1 : 0,
    shift: 0,
  })
  const current = useRef(frame)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a ring that turns goes on when only what is known of its games has changed
  useLayoutEffect(() => {
    const { games, way } = now.current
    const prev = last.current
    last.current = { games, index, tab }
    const swap = prev.tab !== tab
    const entering = !prev.games.length && games.length > 0
    const delta = turn(prev.index, index, games.length)
    const rotating =
      prev.games.length === games.length &&
      prev.games[index]?.id === games[index]?.id &&
      Math.abs(delta) === 1
    const from = current.current.position
    const end: Frame = { position: index, entrance: 1, shift: 0 }
    const draw = (next: Frame) => {
      current.current = next
      setFrame(next)
    }
    if (instant || !games.length || (!swap && !entering && !rotating)) {
      goal.current = index
      draw(end)
      return
    }
    goal.current = rotating && !swap ? goal.current + (games.length === 2 ? way : delta) : index
    const to = goal.current
    const start = Date.now()
    const duration = swap ? 690 : entering ? 840 : 560
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      const t = (Date.now() - start) / duration
      if (t >= 1) {
        goal.current = index
        draw(end)
        return
      }
      if (swap) {
        const shift = Math.sign(tab - prev.tab) * (1 - settle(Math.max(0, t - 0.06) / 0.94)) * 1000
        draw({ ...end, previous: prev, shift })
      } else if (entering) draw({ ...end, entrance: t })
      else draw({ ...end, position: mix(from, to, settle(t)) })
      timer = setTimeout(tick, 16)
    }
    tick()
    return () => clearTimeout(timer)
  }, [ids, index, tab, instant])
  useLayoutEffect(() => {
    last.current.games = games
  }, [games])
  return frame
}
