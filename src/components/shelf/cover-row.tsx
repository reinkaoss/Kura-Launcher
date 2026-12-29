import { View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { cn } from '@/lib/utils'
import { boxSize, Cover } from './cover'

const SCREEN = 1920
const MARGIN = 96
const ROOM = { width: 98, height: 124 }
/** From one cover to the next. */
const PITCH = 116
/** Around the one in focus. */
const FRAME = 5
/** Drawn past both ends of the screen, so that they are there when the row moves. */
const SPARE = 3

/** How far the row has moved to the left: the focus stays in the middle, but for both ends. */
export function rowOffset(index: number, count: number): number {
  const all = count * PITCH - (PITCH - ROOM.width)
  const most = Math.max(0, all - (SCREEN - 2 * MARGIN))
  return Math.max(0, Math.min(most, MARGIN + index * PITCH + ROOM.width / 2 - SCREEN / 2))
}

/** The covers to draw, from the first one up to the end. */
export function rowWindow(index: number, count: number): [first: number, end: number] {
  const offset = rowOffset(index, count) - MARGIN
  return [
    Math.max(0, Math.floor(offset / PITCH) - SPARE),
    Math.min(count, Math.ceil((offset + SCREEN) / PITCH) + SPARE),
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
  const [first, end] = rowWindow(index, games.length)
  return (
    <View
      testID="cover-row"
      className={cn(
        'absolute left-0 right-0 top-[883px]',
        // Fades in, and is gone at once.
        shown && !reduced && 'transition-all duration-200',
      )}
      style={{ height: ROOM.height, opacity: shown ? 1 : 0 }}
    >
      <View
        className={cn('absolute top-0', !reduced && 'transition-all duration-200')}
        // Moved and not placed anew, or the engine would lay it all out again for each picture.
        style={{
          ...ROOM,
          left: MARGIN,
          transform: [{ translateX: -rowOffset(index, games.length) }],
        }}
      >
        {games.slice(first, end).map((game, i) => {
          const at = first + i
          const active = at === index
          const { width, height } = boxSize(game.system, ROOM.width, ROOM.height)
          return (
            <View
              key={game.id}
              testID={active ? 'row-focus' : undefined}
              className={cn(
                'absolute top-0',
                !reduced && 'transition-all duration-150',
                active ? 'scale-[1.14]' : 'scale-100',
                aside ? 'opacity-30' : active ? 'opacity-100' : 'opacity-65',
              )}
              style={{ ...ROOM, left: at * PITCH }}
            >
              <Cover game={game} {...ROOM} at="floor" />
              {active ? (
                <View
                  className="absolute rounded-[9px] border-[3px] border-white"
                  style={{
                    left: Math.round((ROOM.width - width) / 2) - FRAME,
                    top: ROOM.height - height - FRAME,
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
