import { Image, Text, View } from '@prosperokit/react'
import { useState } from 'react'
import type { Game } from '@/lib/games'
import { system } from '@/lib/systems'

/** What stands in for a cover: the colours of the system's own boxes, and the title. */
function Printed({ game }: { game: Game }) {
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

/**
 * Covers that could not be drawn. The engine says so once, however often a picture
 * is asked for again, and a card far from the screen is taken away and made anew.
 */
const broken = new Set<string>()

function SelectionMark() {
  return (
    <View
      className="absolute bottom-[-9px] left-0 right-0 h-[6px] rounded-full"
      style={{ backgroundColor: '#65d5ff' }}
    />
  )
}

// The host may emit onLoad only once per image. Remember the scan's actual shape for other views.
const ratios = new Map<string, number>()
export function Cover({
  game,
  width,
  height,
  active = false,
}: {
  game: Game
  width: number
  height: number
  active?: boolean
}) {
  const [, redraw] = useState(0)
  const source = game.cover
  const ratio = source && ratios.get(source)
  const size = ratio
    ? {
        width: Math.min(width, height * ratio),
        height: Math.min(height, width / ratio),
      }
    : { width, height }
  return (
    <View className="items-center justify-center" style={{ width, height }}>
      <View style={size}>
        {source && !broken.has(source) ? (
          <Image
            key={source}
            source={source}
            style={size}
            resizeMode="contain"
            onLoad={({ nativeEvent }) => {
              if (nativeEvent.width && nativeEvent.height && !ratios.has(source)) {
                ratios.set(source, nativeEvent.width / nativeEvent.height)
                redraw((n) => n + 1)
              }
            }}
            onError={() => {
              broken.add(source)
              redraw((n) => n + 1)
            }}
          />
        ) : (
          <View className="flex-1 overflow-hidden rounded-md bg-ps-surface">
            <Printed game={game} />
          </View>
        )}
        {active ? <SelectionMark /> : null}
      </View>
    </View>
  )
}
