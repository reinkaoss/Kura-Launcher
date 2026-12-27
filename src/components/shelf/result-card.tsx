import { Image, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { memo, type RefObject, useRef, useState } from 'react'
import type { Game } from '@/lib/games'
import { isTile, system } from '@/lib/systems'

/** Every box in one size, so that the rows line up; an app is a square as wide. */
const WIDTH = 188
const HEIGHT = 250
const GAP = 12
const TEXT = 56

/** Known beforehand, so that a list can tell which rows are near the screen. */
export const cardHeight = (tall: boolean) => (tall ? HEIGHT : WIDTH) + GAP + TEXT

/** What stands in for a cover: the colours of the system's own boxes, and the title. */
export function Printed({ game }: { game: Game }) {
  const { short, case: box, tile } = system(game.system)
  return (
    <View className="flex-1" style={{ backgroundColor: box.plastic }}>
      {tile ? null : (
        <View
          className="h-[36px] justify-center px-3"
          style={{ backgroundColor: box.band?.color ?? 'rgba(0,0,0,0.3)' }}
        >
          <Text
            numberOfLines={1}
            className="text-xs font-semibold"
            style={{ color: box.band?.ink ?? '#ffffff' }}
          >
            {short}
          </Text>
        </View>
      )}
      {/* Darkened, so that white can be read on the palest plastic too. */}
      <View className="flex-1 justify-center overflow-hidden bg-black/50 px-3">
        <Text className="text-base font-normal text-white">{game.title}</Text>
      </View>
    </View>
  )
}

/** What the cards of one grid tell the page, so that it can keep the focus in sight. */
export interface GridFocus {
  /** The row with the focus. */
  row: number
  /** The first card of every row that is drawn. */
  leads: Map<number, NativeHandle>
}

/**
 * Covers that could not be drawn. The engine says so once, however often a picture
 * is asked for again, and a card far from the screen is taken away and made anew.
 */
const broken = new Set<string>()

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
  const [, setFailed] = useState<string>()
  const { name, short } = system(game.system)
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
      className="transition-all duration-150 focus:scale-[1.05]"
      style={{ width: WIDTH, height: cardHeight(tall), gap: GAP }}
    >
      {({ focused }) => (
        <>
          <View className="justify-end" style={{ height: tall ? HEIGHT : WIDTH }}>
            <View className="overflow-hidden rounded-md bg-ps-surface" style={size}>
              {game.cover && !broken.has(game.cover) ? (
                <Image
                  key={game.cover}
                  source={game.cover}
                  resizeMode="cover"
                  style={size}
                  onError={() => {
                    if (game.cover) broken.add(game.cover)
                    setFailed(game.cover)
                  }}
                />
              ) : (
                <Printed game={game} />
              )}
            </View>
            {focused ? <SelectionMark /> : null}
          </View>
          <View style={{ height: TEXT }}>
            <Text numberOfLines={1} className="text-sm font-normal text-ps-text">
              {game.title}
            </Text>
            <Text numberOfLines={1} className="text-xs text-ps-text-muted">
              {tile ? name : short}
            </Text>
          </View>
        </>
      )}
    </Pressable>
  )
})

export function SelectionMark() {
  return (
    <View
      className="absolute bottom-[-9px] left-0 right-0 h-[6px] rounded-full"
      style={{ backgroundColor: '#65d5ff' }}
    />
  )
}
