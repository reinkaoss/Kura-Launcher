import { Image, Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { isTile, system } from '@/lib/systems'
import { useArt } from './art'

// The same numbers as the 3D shelf, so that changing from one to the other moves nothing.
// They are kept here on purpose: this file must work when the 3D shelf does not.
const SCREEN = { width: 1920, height: 1080 }
/** The left edge of the case in focus, and the line every case stands on. */
const LEFT = 96
const FLOOR = 945
/** Between two cases. */
const GAP = 44
/** Pixels a millimetre: in focus and on the shelf. */
const LARGE = 3.07
const SMALL = 2.35
/** How much of a case not in focus is shown. */
const DIMMED = 0.8
/** Millimetres: the hinge side, the opening side, and corners no system gives. */
const SPINE = 4.5
const EDGE = 1.6
const CORNER = 3.2

export interface FlatPlace {
  game: Game
  focus: boolean
  left: number
  top: number
  width: number
  height: number
  /** Pixels a millimetre. */
  scale: number
}

/**
 * Where each case stands: the one in focus first, the games after it to its
 * right until the screen is full. `lifted` leaves the case in focus alone.
 */
export function flatPlaces(games: Game[], index: number, lifted: boolean): FlatPlace[] {
  const places: FlatPlace[] = []
  if (!Number.isInteger(index) || index < 0) return places
  let left = LEFT
  for (let i = index; i < games.length && left < SCREEN.width; i++) {
    const game = games[i]
    if (!game) break
    const focus = i === index
    const scale = focus ? LARGE : SMALL
    const { w, h } = system(game.system).case
    const width = Math.round(w * scale)
    const height = Math.round(h * scale)
    places.push({ game, focus, left, top: FLOOR - height, width, height, scale })
    if (lifted) break
    left += width + GAP
  }
  return places
}

function FlatCase({ game, focus, left, top, width, height, scale }: FlatPlace) {
  const shape = system(game.system).case
  const tile = isTile(game.system)
  const { failed, events } = useArt(game.cover)
  const radius = Math.round((shape.radius ?? CORNER) * scale)
  // A tile is all front: no hinge and no opening.
  const spine = tile ? 0 : Math.round(SPINE * scale)
  const edge = tile ? 0 : Math.round(EDGE * scale)
  const front = { width: width - spine - edge, height }
  const print = Math.round(9 * scale)
  return (
    <View
      testID={focus ? 'flat-focus' : undefined}
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        opacity: focus ? 1 : DIMMED,
        borderRadius: radius,
        backgroundColor: shape.plastic,
        shadowColor: '#000000',
        shadowOffset: { width: Math.round(4 * scale), height: Math.round(6 * scale) },
        shadowOpacity: 0.55,
        shadowRadius: Math.round(8 * scale),
      }}
    >
      <View
        style={{ flexDirection: 'row', width, height, borderRadius: radius, overflow: 'hidden' }}
      >
        {tile ? null : (
          <View style={{ width: spine, height }}>
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: Math.round(spine * 0.36),
                height,
                backgroundColor: 'rgba(255,255,255,0.28)',
              }}
            />
            <View
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                width: Math.round(spine * 0.29),
                height,
                backgroundColor: 'rgba(0,0,0,0.45)',
              }}
            />
          </View>
        )}
        {game.cover && !failed ? (
          <Image
            key={game.cover}
            source={game.cover}
            resizeMode="cover"
            style={front}
            {...events}
          />
        ) : (
          // Darkened, so that white can be read on the palest plastic too.
          <View
            style={{
              ...front,
              justifyContent: 'center',
              padding: Math.round(8 * scale),
              backgroundColor: 'rgba(0,0,0,0.5)',
            }}
          >
            <Text
              numberOfLines={4}
              style={{
                color: '#ffffff',
                fontSize: print,
                lineHeight: Math.round(print * 1.2),
                fontWeight: 'bold',
              }}
            >
              {game.title}
            </Text>
          </View>
        )}
        {tile ? null : <View style={{ width: edge, height, backgroundColor: 'rgba(0,0,0,0.3)' }} />}
      </View>
    </View>
  )
}

/**
 * The shelf without the 3D picture: the same cases in the same places, drawn
 * flat by the interface itself. For when 3D is switched off or has failed.
 * Only shows: the page moves `index`. `lifted`: a panel covers the right of the screen.
 */
export function FlatShelf({
  games,
  index,
  lifted,
}: {
  games: Game[]
  index: number
  lifted: boolean
}) {
  const hero = games[index]?.hero
  return (
    <View testID="flat-shelf" style={{ position: 'absolute', left: 0, top: 0, ...SCREEN }}>
      {hero ? (
        <Image
          key={hero}
          source={hero}
          resizeMode="cover"
          style={{ ...SCREEN, opacity: 0.35 }}
          testID="flat-hero"
        />
      ) : null}
      {flatPlaces(games, index, lifted).map((place) => (
        <FlatCase key={place.game.id} {...place} />
      ))}
    </View>
  )
}
