import { Image, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import type { ReactNode } from 'react'
import { isInk } from '@/lib/heroes'
import type { Part, Place } from '@/native-modules'
import { useArt, usePart } from './art'

/** The room for a logo. Scaled to fit without changing its shape. */
const LOGO = { width: 480, height: 80 }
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

/** The game's own logo, or `children` when it cannot be read. */
export function Logo({
  source,
  room = LOGO,
  children,
}: {
  source: string
  room?: { width: number; height: number }
  children: ReactNode
}) {
  const { ratio, failed, late, events } = useArt(source)
  const found = usePart(source)
  if (failed) return children
  const known = found !== undefined && (ratio !== undefined || late)
  const part = found ?? WHOLE
  const ink = isInk(source)
  // Its margins are left out, or it would be small beside one that has none. Until they are
  // known it takes all the room, so that what is below it moves only once.
  const shape = known && ratio ? (ratio * part.width) / part.height : room.width / room.height
  const height = Math.min(room.height, room.width / shape)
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
