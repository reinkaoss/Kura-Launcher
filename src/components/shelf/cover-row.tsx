import { View } from '@prosperokit/react'
import { useMemo } from 'react'
import type { Game } from '@/lib/games'
import { system } from '@/lib/systems'
import { cn } from '@/lib/utils'
import { Cover } from './cover'

const SCREEN = 1920
const MARGIN = 96
const HEIGHT = 124
const GAP = 18
/** Around the one in focus. */
const FRAME = 5
/** How dark the others are. */
const DIM = 0.38
/** Drawn past both ends of the screen, so that they are there when the row moves. */
const SPARE = 3
/** Millimetres: a box that is lower than this is lower in the row too. */
const TALL = 170

export interface RowPlace {
  left: number
  width: number
  height: number
}

/** Where each cover stands in the row: all on one line, and each as wide as its box is. */
export function rowPlaces(games: Pick<Game, 'system'>[]): RowPlace[] {
  let left = 0
  return games.map((game) => {
    const { w, h } = system(game.system).case
    const height = Math.round(HEIGHT * Math.min(1, h / TALL))
    const place = { left, width: Math.round((height * w) / h), height }
    left += place.width + GAP
    return place
  })
}

/** How far the row has moved to the left: the focus stays in the middle, but for both ends. */
export function rowOffset(index: number, places: RowPlace[]): number {
  const [at, last] = [places[index], places.at(-1)]
  if (!at || !last) return 0
  const most = Math.max(0, last.left + last.width - (SCREEN - 2 * MARGIN))
  return Math.max(0, Math.min(most, MARGIN + at.left + at.width / 2 - SCREEN / 2))
}

/** The covers to draw, from the first one up to the end. */
export function rowWindow(index: number, places: RowPlace[]): [first: number, end: number] {
  const start = rowOffset(index, places) - MARGIN
  const first = places.findIndex(({ left, width }) => left + width > start)
  const end = places.findIndex(({ left }) => left >= start + SCREEN)
  return [
    Math.max(0, first - SPARE),
    end < 0 ? places.length : Math.min(places.length, end + SPARE),
  ]
}

/** All games of the tab in a row at the bottom, for a view that shows one case at a time. */
export function CoverRow({
  games,
  index,
  shown,
  aside,
  reduced,
}: {
  games: Game[]
  index: number
  shown: boolean
  /** A panel is open, and all that is beside it steps back. */
  aside: boolean
  reduced: boolean
}) {
  const places = useMemo(() => rowPlaces(games), [games])
  const [first, end] = rowWindow(index, places)
  return (
    <View
      testID="cover-row"
      className={cn(
        'absolute left-0 right-0 top-[892px]',
        // Fades in, and is gone at once.
        shown && !reduced && 'transition-all duration-200',
      )}
      style={{ height: HEIGHT, opacity: shown ? 1 : 0 }}
    >
      <View
        className={cn('absolute top-0', !reduced && 'transition-all duration-200')}
        // Moved and not placed anew, or the engine would lay it all out again for each picture.
        style={{
          width: 1,
          height: HEIGHT,
          left: MARGIN,
          transform: [{ translateX: -rowOffset(index, places) }],
        }}
      >
        {places.slice(first, end).map(({ left, width, height }, i) => {
          const game = games[first + i]
          if (!game) return null
          const active = first + i === index
          return (
            <View
              key={game.id}
              testID={active ? 'row-focus' : undefined}
              className={cn(
                'absolute top-0',
                !reduced && 'transition-all duration-150',
                active ? 'scale-[1.12]' : 'scale-100',
                aside ? 'opacity-30' : 'opacity-100',
              )}
              style={{ left, width, height: HEIGHT }}
            >
              <Cover game={game} width={width} height={HEIGHT} at="floor" dim={active ? 0 : DIM} />
              {active ? (
                <View
                  className="absolute rounded-[9px] border-[3px] border-white"
                  style={{
                    left: -FRAME,
                    top: HEIGHT - height - FRAME,
                    width: width + 2 * FRAME,
                    height: height + 2 * FRAME,
                  }}
                />
              ) : null}
            </View>
          )
        })}
      </View>
    </View>
  )
}
