import { Image, View } from '@prosperokit/react'
import { type Game, isTitled } from '@/lib/games'
import { isTile, printColours, system } from '@/lib/systems'
import { Front } from './cover'
import { Movie } from './movie'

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
/** The middle of a case that is held up beside a panel. */
const HELD = { x: 600, y: 605 }
const DIM = 'rgba(0,0,0,0.3)'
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

const place = (game: Game, focus: boolean, left: number): FlatPlace => {
  const scale = focus ? LARGE : SMALL
  const { w, h } = system(game.system).case
  const [width, height] = [Math.round(w * scale), Math.round(h * scale)]
  return { game, focus, left, top: FLOOR - height, width, height, scale }
}

/**
 * Where each case stands: the one in focus first, the games after it to its
 * right until the screen is full.
 */
export function flatPlaces(games: Game[], index: number): FlatPlace[] {
  const places: FlatPlace[] = []
  if (!Number.isInteger(index) || index < 0) return places
  let left = LEFT
  for (let i = index; i < games.length && left < SCREEN.width; i++) {
    const game = games[i]
    if (!game) break
    const next = place(game, i === index, left)
    places.push(next)
    left += next.width + GAP
  }
  return places
}

/** All that is drawn: also the case before it, which stands partly off the screen. */
function drawn(games: Game[], index: number, lifted: boolean): FlatPlace[] {
  const places = flatPlaces(games, index)
  const [first] = places
  if (!first) return places
  if (lifted) {
    const { width, height } = first
    const at = { left: HELD.x - Math.round(width / 2), top: HELD.y - Math.round(height / 2) }
    return [{ ...first, ...at }]
  }
  const before = games[index - 1]
  if (!before) return places
  const { width } = place(before, false, 0)
  return [place(before, false, LEFT - GAP - width), ...places]
}

function FlatCase({ game, focus, left, top, width, height, scale }: FlatPlace) {
  const box = system(game.system).case
  const tile = isTile(game.system)
  const radius = Math.round((box.radius ?? CORNER) * scale)
  // A tile is all front: no hinge and no opening.
  const spine = tile ? 0 : Math.round(SPINE * scale)
  const edge = tile ? 0 : Math.round(EDGE * scale)
  const front = { width: width - spine - edge, height }
  return (
    <View
      testID={focus ? 'flat-focus' : undefined}
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        borderRadius: radius,
        backgroundColor: box.plastic,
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
        <Front game={game} {...front} frame={tile ? 0 : SPINE + EDGE} />
        {tile ? null : <View style={{ width: edge, height, backgroundColor: 'rgba(0,0,0,0.3)' }} />}
        {focus ? null : (
          // Not in focus. Seen through, the picture behind it would show.
          <View
            style={{ position: 'absolute', left: 0, top: 0, width, height, backgroundColor: DIM }}
          />
        )}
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
  movie = 0,
  games,
  index,
  lifted,
}: {
  games: Game[]
  index: number
  lifted: boolean
  movie?: number
}) {
  const game = games[index]
  const hero = game?.hero
  // A logo in the picture itself is all but gone behind the one beside the cases. The
  // characters to the left of it stay as they are.
  const side: [Stop, Stop] =
    game && isTitled(game)
      ? [
          [0.36, '#070e1b00'],
          [0.54, '#070e1bf7'],
        ]
      : [
          [0.34, '#070e1b00'],
          [0.61, '#070e1b99'],
        ]
  return (
    <View testID="flat-shelf" style={{ position: 'absolute', left: 0, top: 0, ...SCREEN }}>
      {hero ? (
        <>
          <Image
            key={hero}
            source={hero}
            resizeMode="cover"
            style={{ ...SCREEN, opacity: 0.9 }}
            testID="flat-hero"
          />
          <Movie opacity={movie} />
          <Shade angle={180} from={[0, '#070e1bb3']} to={[0.24, '#070e1b00']} />
          <Shade angle={90} from={side[0]} to={side[1]} />
          <Shade angle={180} from={[0.36, '#070e1b00']} to={[1, '#070e1bcc']} />
        </>
      ) : game ? (
        // The colour of its box, as far as a page may have one.
        <Shade
          angle={180}
          from={[0, `${printColours(game.system).top}80`]}
          to={[0.8, '#070e1b00']}
        />
      ) : null}
      {!hero ? <Movie opacity={movie} /> : null}
      {drawn(games, index, lifted).map((p) => (
        <FlatCase key={p.game.id} {...p} />
      ))}
    </View>
  )
}

type Stop = [offset: number, color: string]

/** Darkens a side of the picture, so that what stands there can be read. */
function Shade({ angle, from, to }: { angle: number; from: Stop; to: Stop }) {
  const stops = [from, to].map(([offset, color]) => ({ offset, color }))
  return (
    <View
      style={{
        ...SCREEN,
        position: 'absolute',
        left: 0,
        top: 0,
        backgroundGradient: { angle, stops },
      }}
    />
  )
}
