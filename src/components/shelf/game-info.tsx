import { Image, type NativeHandle, Text, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'
import { isInk } from '@/lib/heroes'
import { cn } from '@/lib/utils'
import type { Part, Place } from '@/native-modules'
import { useArt, usePart } from './art'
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
      <Lines width={640} size={44} className="text-center font-light text-ps-text">
        {children}
      </Lines>
    </View>
  )
}

interface GameInfoProps {
  clearColumn: boolean
  showStats: boolean
  description: boolean
  game: Game
  /** Availability and other exceptional states. */
  details: string
  /** What pressing play is called here; nothing when it cannot be started. */
  play?: string
  /** It is not on this console. */
  missing: boolean
  /** What Cross acts on now: Play is only white while that is Play. */
  area: Area
  /** The first button, which Up from the cases goes to, and what is to the left of it. */
  first: RefObject<NativeHandle | null>
  left?: RefObject<NativeHandle | null>
  onArea: (area: Area) => void
  onPlay: () => void
  onMore: () => void
}

/** Where the focus is on the home screen: the cases, a button beside them, or the top bar. */
export type Area = 'sort' | 'cases' | 'play' | 'more' | 'bar'

/**
 * In the middle of the space beside the cases when that is clear. Above the cases it stands
 * on one line instead, so that the buttons stay where they are from game to game.
 */
export function GameInfo({
  clearColumn,
  game,
  showStats,
  description,
  details,
  play,
  missing,
  area,
  first,
  left,
  onArea,
  onPlay,
  onMore,
}: GameInfoProps) {
  const logo = game.logo
  const ahead = area === 'cases' || area === 'play'
  return (
    <View
      testID="info"
      className={cn(
        'absolute right-[96px] top-0 w-[640px] items-center gap-4',
        clearColumn ? 'justify-center' : 'justify-end',
      )}
      // The top bar ends at y=120. A clear column spans y=120…960 around screen centre;
      // the near edge of the tallest case that is not in focus begins at y=493, and the ring
      // around a button takes 7 more.
      style={{ height: clearColumn ? 840 : 344 }}
    >
      {logo ? <Logo key={logo} source={logo} title={game.title} /> : <Title>{game.title}</Title>}
      {details || (description && game.about) ? (
        <View testID="about">
          <Lines width={640} size={24} className="text-center font-normal text-white">
            {[details, description && game.about].filter(Boolean).join('  ·  ')}
          </Lines>
        </View>
      ) : null}
      {showStats ? <Figures game={game} /> : null}
      <View className="mt-2 flex-row items-center gap-4">
        {play ? (
          <Button
            ref={first}
            nextFocusLeft={left}
            testID="play"
            variant="default"
            className={cn('min-w-[288px] px-12', !ahead && 'bg-white/20')}
            labelClassName={cn('text-lg font-normal', !ahead && 'text-white')}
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
          className="w-[64px] gap-[6px] bg-white/20 px-0 focus:ring-[3px] focus:ring-ps-accent-strong focus:ring-offset-4"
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
      </View>
    </View>
  )
}
