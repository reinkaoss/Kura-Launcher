import { Image, type NativeHandle, Text, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'
import { isInk } from '@/lib/heroes'
import { cn } from '@/lib/utils'
import type { Part, Place } from '@/native-modules'
import { useArt, usePart } from './art'
import { Key } from './controls'
import { Figures } from './figures'
import { Lines } from './lines'

/** The room for a logo. Scaled to fit without changing its shape. */
const LOGO = { width: 480, height: 96 }
/** Shown when nothing can tell what part of a logo is drawn on. */
const WHOLE: Omit<Part, 'ratio'> = {
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  black: [],
  mixed: false,
}
/** Where white copies stand behind a logo with black lettering, which gives it an edge. */
const RIM = [-2, 0, 2]
  .flatMap((x) => [-2, 0, 2].map((y) => [x, y] as const))
  .filter(([x, y]) => x || y)

function Logo({ source, title }: { source: string; title: string }) {
  const { ratio, failed, late, events } = useArt(source)
  const found = usePart(source)
  if (failed) return <Title>{title}</Title>
  const known = found !== undefined && (ratio !== undefined || late)
  const part = found ?? WHOLE
  const ink = isInk(source)
  // Its margins are left out, or it would be small beside one that has none. Until they are
  // known it takes all the room, so that what is below it moves only once.
  const shape = known && ratio ? (ratio * part.width) / part.height : LOGO.width / LOGO.height
  const height = Math.min(LOGO.height, LOGO.width / shape)
  const width = height * shape
  const all = {
    left: -part.left * (width / part.width),
    top: -part.top * (height / part.height),
    width: width / part.width,
    height: height / part.height,
  }
  return (
    <View testID="logo" style={{ width, height }}>
      {[...(part.mixed && !ink ? RIM : []), [0, 0] as const].map(([x, y]) => (
        <Image
          key={`${x} ${y}`}
          source={source}
          resizeMode="contain"
          style={{
            position: 'absolute',
            ...all,
            left: all.left + x,
            top: all.top + y,
            opacity: known ? 1 : 0,
            // Drawn in black, for paper: it takes the colour of the text here.
            ...((ink || x || y) && { tintColor: colors.text }),
          }}
          {...events}
        />
      ))}
      {ink
        ? null
        : part.black.map((place) => (
            <Lettering key={`${place.left} ${place.top}`} source={source} place={place} all={all} />
          ))}
    </View>
  )
}

/**
 * Black letters in a logo, in the colour of the text here, exactly over those in the logo
 * itself. `place`: where they stand in it; `all`: where the whole picture is.
 */
function Lettering({
  source,
  place,
  all,
}: {
  source: string
  place: Place
  all: { left: number; top: number; width: number; height: number }
}) {
  // Whole pixels, or the engine would round this and the picture in it differently.
  const left = Math.round(all.left + place.left * all.width)
  const top = Math.round(all.top + place.top * all.height)
  return (
    <View
      testID="lettering"
      className="absolute overflow-hidden"
      style={{
        left,
        top,
        width: Math.round(all.left + (place.left + place.width) * all.width) - left,
        height: Math.round(all.top + (place.top + place.height) * all.height) - top,
      }}
    >
      <Image
        source={source}
        resizeMode="contain"
        style={{
          position: 'absolute',
          ...all,
          left: all.left - left,
          top: all.top - top,
          tintColor: colors.text,
        }}
      />
    </View>
  )
}

function Title({ children }: { children: string }) {
  return (
    <View testID="title">
      <Lines width={640} size={40} className="text-center font-light text-ps-text">
        {children}
      </Lines>
    </View>
  )
}

interface GameInfoProps {
  changing: boolean
  showStats: boolean
  description: boolean
  game: Game
  /** Availability and other exceptional states. */
  details: string
  /** What pressing play is called here; nothing when it cannot be started. */
  play?: string
  /** It is not on this console. */
  missing: boolean
  /** Where the focus is. A button is only white while it is there, as on every other page. */
  area: Area
  /** Shows that Up goes to the buttons. */
  hint?: boolean
  /** The first button, which Up from the cases goes to, and what is to the left of it. */
  first: RefObject<NativeHandle | null>
  left?: RefObject<NativeHandle | null>
  onArea: (area: Area) => void
  onPlay: () => void
  onMore: () => void
}

/** Where the focus is on the home screen: the cases, a button beside them, or the top bar. */
export type Area = 'sort' | 'cases' | 'play' | 'more' | 'bar' | 'dock'

/** Shared by every shelf. Reserve two lines for both title and description.
 * The bar ends at y=120. The remaining 840px band has its centre at y=540. */
export function GameInfo({
  changing,
  game,
  showStats,
  description,
  details,
  play,
  missing,
  area,
  hint,
  first,
  left,
  onArea,
  onPlay,
  onMore,
}: GameInfoProps) {
  const logo = game.logo
  const chosen = area === 'play'
  return (
    <View
      testID="info"
      className="absolute right-[96px] top-0 h-[840px] w-[640px] items-center justify-center"
    >
      <View className="items-center gap-2" style={{ opacity: changing ? 0 : 1 }}>
        <View testID="logo-slot" className="h-[108px] items-center justify-center">
          {logo ? (
            <Logo key={logo} source={logo} title={game.title} />
          ) : (
            <Title>{game.title}</Title>
          )}
        </View>
        {description || details ? (
          <View testID="about" className="h-[70px] justify-center">
            <Lines width={640} size={26} className="text-center font-normal text-white">
              {[details, description && game.about].filter(Boolean).join('  ·  ')}
            </Lines>
          </View>
        ) : null}
        {showStats ? (
          <View className="h-[70px] justify-center">
            <Figures game={game} />
          </View>
        ) : null}
      </View>
      <View testID="actions" className="mt-5 h-[64px] flex-row items-center gap-4">
        {/* As wide as More on the right, so that Play sits directly beneath the logo. */}
        <View testID="way-up" className="w-[64px] items-center">
          {hint ? <Key button="up" /> : null}
        </View>
        {play ? (
          <Button
            ref={first}
            nextFocusLeft={left}
            testID="play"
            variant="default"
            className={cn(
              'min-w-[288px] border-2 border-white/60 px-12 focus:ring-[5px]',
              !chosen && 'bg-black/70',
            )}
            labelClassName={cn('text-lg font-normal', !chosen && 'text-white')}
            onFocus={() => onArea('play')}
            onPress={onPlay}
          >
            {play}
          </Button>
        ) : missing ? (
          // In the place and the size of the button, so that nothing moves between games.
          <View className="h-[64px] min-w-[288px] items-center justify-center rounded-full border border-white/30 bg-black/20 px-12">
            <Text className="text-lg font-normal text-white/80">Not installed</Text>
          </View>
        ) : null}
        <Button
          ref={play ? undefined : first}
          nextFocusLeft={play ? undefined : left}
          testID="more"
          variant="secondary"
          className="w-[64px] gap-[6px] border-2 border-white/60 bg-black/70 px-0 focus:ring-[5px] focus:ring-ps-accent-strong focus:ring-offset-4"
          onFocus={() => onArea('more')}
          onPress={onMore}
        >
          {({ focused }) =>
            [0, 1, 2].map((dot) => (
              <View
                key={dot}
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: focused ? colors.onSelection : colors.text,
                }}
              />
            ))
          }
        </Button>
        {play || missing ? null : <View className="w-[64px]" />}
      </View>
    </View>
  )
}
