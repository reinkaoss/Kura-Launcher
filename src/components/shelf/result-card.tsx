import { type NativeHandle, Pressable, View } from '@prosperokit/react'
import { memo, type RefObject, useRef } from 'react'
import type { Game } from '@/lib/games'
import { isTile } from '@/lib/systems'
import { cn } from '@/lib/utils'
import { Cover, CoverTitle, stance, standing } from './cover'
import { SystemBadge } from './system-badge'

/** Every box in one size, so that the rows line up and two of them fit; an app is a square as wide. */
const WIDTH = 188
const HEIGHT = 218
const GAP = 12
/** The badge, what is between, and three lines of a title. */
const TEXT = 32 + GAP + 72

/**
 * Known beforehand, so that a list can tell which rows are near the screen. The same for all:
 * in a row of only apps, which are lower, the rest is left free below them.
 */
export const CARD_HEIGHT = HEIGHT + GAP + TEXT
/**
 * The engine scrolls until 48 pixels are free above and below what has the focus. What takes it
 * is this much smaller than the card at either end, so that the list always stops where two
 * whole rows are on the screen, and nothing of a third.
 */
const INSET = 32

/** What the cards of one grid tell the page, so that it can keep the focus in sight. */
export interface GridFocus {
  /** The row with the focus. */
  row: number
  /** The first card of every row that is drawn. */
  leads: Map<number, NativeHandle>
}

interface ResultCardProps {
  game: Game
  grid: GridFocus
  /** Whether one of the cards has the focus, so that the others step back. */
  among: boolean
  row: number
  /** Whether a box stands in the same row: an app then stands on the line the boxes stand on. */
  tall: boolean
  /** Where Up goes, when that is not the row above. */
  above?: RefObject<NativeHandle | null>
  /** At an end of its row, where Left or Right stays instead of going to another row. */
  first: boolean
  last: boolean
  onFocus: () => void
  onChoose: (game: Game) => void
}

/** One game found: its cover, its title and its system. Remembered, as a list draws it often. */
export const ResultCard = memo(function ResultCard({
  game,
  grid,
  among,
  row,
  tall,
  above,
  first,
  last,
  onFocus,
  onChoose,
}: ResultCardProps) {
  const self = useRef<NativeHandle>(null)
  const tile = isTile(game.system)
  const size = { width: WIDTH, height: tile ? WIDTH : HEIGHT }
  return (
    <Pressable
      ref={(handle) => {
        self.current = handle
        if (!first) return
        if (handle) grid.leads.set(row, handle)
        else grid.leads.delete(row)
      }}
      testID={`result-${game.id}`}
      nextFocusUp={above}
      nextFocusLeft={first ? self : undefined}
      nextFocusRight={last ? self : undefined}
      onFocus={() => {
        grid.row = row
        onFocus()
      }}
      onPress={() => onChoose(game)}
      style={{ width: WIDTH, height: CARD_HEIGHT - 2 * INSET, marginTop: INSET }}
    >
      {({ focused }) => (
        <View
          className={cn('absolute left-0', stance(standing(focused, among)))}
          style={{ top: -INSET, width: WIDTH, gap: GAP }}
        >
          <View className="justify-end" style={{ height: tall ? HEIGHT : WIDTH }}>
            <Cover game={game} {...size} at="floor" raised={focused} />
          </View>
          <View className="items-center" style={{ height: TEXT, gap: GAP }}>
            {/* First, so that they stand in one line however long the titles are. */}
            <SystemBadge id={game.system} small />
            {/* Nothing else on this page has the whole title. */}
            <CoverTitle width={WIDTH} most={3}>
              {game.title}
            </CoverTitle>
          </View>
        </View>
      )}
    </Pressable>
  )
})
