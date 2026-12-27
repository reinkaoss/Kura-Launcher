import { type NativeHandle, Pressable, View } from '@prosperokit/react'
import { memo, type RefObject, useRef } from 'react'
import type { Game } from '@/lib/games'
import { isTile } from '@/lib/systems'
import { Cover, CoverTitle } from './cover'
import { SystemBadge } from './system-badge'

/** Every box in one size, so that the rows line up and two of them fit; an app is a square as wide. */
const WIDTH = 188
const HEIGHT = 200
const GAP = 12
const TEXT = 88

/** Known beforehand, so that a list can tell which rows are near the screen. */
export const cardHeight = (tall: boolean) => (tall ? HEIGHT : WIDTH) + GAP + TEXT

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
  row: number
  /** Whether a box stands in the same row: an app then stands on the line the boxes stand on. */
  tall: boolean
  /** Where Up goes, when that is not the row above. */
  above?: RefObject<NativeHandle | null>
  /** At an end of its row, where Left or Right stays instead of going to another row. */
  first: boolean
  last: boolean
  onChoose: (game: Game) => void
}

/** One game found: its cover, its title and its system. Remembered, as a list draws it often. */
export const ResultCard = memo(function ResultCard({
  game,
  grid,
  row,
  tall,
  above,
  first,
  last,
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
      }}
      onPress={() => onChoose(game)}
      className="transition-all duration-150 opacity-80 focus:scale-[1.08] focus:opacity-100"
      style={{ width: WIDTH, height: cardHeight(tall), gap: GAP }}
    >
      {({ focused }) => (
        <>
          <View className="justify-end" style={{ height: tall ? HEIGHT : WIDTH }}>
            <Cover game={game} {...size} at="floor" raised={focused} />
          </View>
          <View className="items-center gap-2" style={{ height: TEXT }}>
            <CoverTitle width={WIDTH} bright={focused}>
              {game.title}
            </CoverTitle>
            <SystemBadge id={game.system} small />
          </View>
        </>
      )}
    </Pressable>
  )
})
