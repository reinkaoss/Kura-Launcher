import { Image, Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { system } from '@/lib/systems'
import { cn } from '@/lib/utils'
import { useArt } from './art'
import { Lines } from './lines'

/** What stands in for a cover: the colours of the system's own boxes, and the title. */
function Printed({ game, width }: { game: Game; width: number }) {
  const { short, case: box, tile } = system(game.system)
  // Small covers get small letters, so that the start of a long title is not pushed out.
  const small = width < 140
  const size = small ? 14 : 20
  const pad = small ? 8 : 14
  return (
    <View className="flex-1" style={{ backgroundColor: box.plastic }}>
      {tile || width < 90 ? null : (
        <View
          className="justify-center"
          style={{
            height: small ? 24 : 36,
            paddingHorizontal: pad,
            backgroundColor: box.band?.color ?? 'rgba(0,0,0,0.3)',
          }}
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
      <View
        className="flex-1 justify-center overflow-hidden bg-black/50"
        style={{ paddingHorizontal: pad }}
      >
        {width < 90 ? null : (
          <Lines width={width - 2 * pad} size={size} most={5} className="font-normal text-white">
            {game.title}
          </Lines>
        )}
      </View>
    </View>
  )
}

/**
 * How the one in focus stands out from the others beside it: it comes forward, and they
 * step back. `idle`: the focus is not among them at all.
 */
export type Standing = 'front' | 'back' | 'idle'

export const standing = (active: boolean, focused: boolean): Standing =>
  focused ? (active ? 'front' : 'back') : 'idle'

/** The classes for `Standing`, for a cover together with its title. */
export const stance = (at: Standing) =>
  cn(
    'transition-all duration-150',
    at === 'front' ? 'scale-[1.08] opacity-100' : at === 'back' ? 'opacity-70' : 'opacity-100',
  )

const SIDES = {
  center: 'items-center justify-center',
  /** On the line that all the covers of a row stand on. */
  floor: 'items-center justify-end',
  left: 'items-start justify-start',
}

/** A cover in its own shape, as large as fits in the room there is. Never cut off. */
export function Cover({
  game,
  width,
  height,
  at = 'center',
  raised = false,
}: {
  game: Game
  width: number
  height: number
  at?: keyof typeof SIDES
  /** With a shadow below it. */
  raised?: boolean
}) {
  const source = game.cover
  const { ratio, failed, events } = useArt(source)
  const box = system(game.system).case
  const shape = source && !failed ? ratio : box.w / box.h
  const size = shape
    ? {
        width: Math.round(Math.min(width, height * shape)),
        height: Math.round(Math.min(height, width / shape)),
      }
    : { width, height }
  return (
    <View className={SIDES[at]} style={{ width, height }}>
      <View
        style={{
          ...size,
          ...(raised && {
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 14 },
            shadowOpacity: 0.6,
            shadowRadius: 26,
          }),
        }}
      >
        {source && !failed ? (
          <Image key={source} source={source} style={size} resizeMode="contain" {...events} />
        ) : (
          <View className="flex-1 overflow-hidden rounded-sm">
            <Printed game={game} width={size.width} />
          </View>
        )}
      </View>
    </View>
  )
}

/** The title below a cover, on as many of two lines as it takes. */
export function CoverTitle({
  children,
  width,
  bright = true,
}: {
  children: string
  width: number
  bright?: boolean
}) {
  return (
    <View className="items-center" style={{ width, height: 48 }}>
      <Lines
        width={width}
        size={18}
        className={cn('text-center', bright ? 'text-white' : 'text-white/80')}
      >
        {children}
      </Lines>
    </View>
  )
}
