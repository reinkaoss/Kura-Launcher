import { Image, Text, View } from '@prosperokit/react'
import { type Game, isTitled } from '@/lib/games'
import { isTile, printColours, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { Front, Strip } from './cover'
import type { CaseView } from './layout'
import { BOLD } from './lines'
import { useLogo } from './system-badge'

// The same numbers as the 3D shelf, so that changing from one to the other moves little.
// They are kept here on purpose: this file must work when the 3D shelf does not.
const SCREEN = { width: 1920, height: 1080 }
/** The line that a case stands on, and pixels a millimetre: in focus, and beside it. */
const STAND = {
  Showcase: { focus: { floor: 771, scale: 3.58 }, other: { floor: 696, scale: 2.7 } },
  Bookshelf: { focus: { floor: 768, scale: 3.54 }, other: { floor: 747, scale: 3.29 } },
}
/** The same for a case that stands on its own at the left, with its disc half way out. */
const ALONE = { floor: 761, scale: 3.46 }
/** How much of the disc's width its middle is inside the case. */
const DISC_INSIDE = 0.035
/** Between two cases, and beside the one in focus. */
const GAP = { Showcase: [50, 87], Bookshelf: [7, 38] } as const
/** What a panel leaves of the screen, and what is kept free at the ends of a bookshelf. */
const LEFT_OVER = 1200
const MARGIN = 96
/** Millimetres: a box that is larger is shown smaller, or it would stand in the bar at the top. */
const MOST = { w: 190, h: 176 }
const DIM = 'rgba(0,0,0,0.3)'
/** The type on a spine is no smaller: a title that is too long for it ends in dots. */
const SMALLEST = 14
/** Millimetres: the hinge side, the opening side, and corners no system gives. */
const SPINE = 4.5
const EDGE = 1.6
export const CORNER = 3.2

export interface FlatPlace {
  game: Game
  focus: boolean
  /** Only its spine is seen. */
  shut: boolean
  left: number
  top: number
  width: number
  height: number
  /** Pixels a millimetre. */
  scale: number
}

/** Where each case on the screen stands. `width`: how much of the screen there is for them. */
export function flatPlaces(
  games: Game[],
  index: number,
  view: CaseView,
  width = SCREEN.width,
): FlatPlace[] {
  const chosen = games[index]
  if (!chosen) return []
  if (view === 'Disc') {
    const { w, h } = system(chosen.system).case
    const scale = ALONE.scale * Math.min(1, MOST.w / w, MOST.h / h)
    const size = { width: Math.round(w * scale), height: Math.round(h * scale) }
    const place = { left: MARGIN, top: ALONE.floor - size.height, ...size, scale }
    return [{ game: chosen, focus: true, shut: false, ...place }]
  }
  let x = 0
  const row = games.map((game, i): FlatPlace => {
    const focus = i === index
    const { floor, scale: usual } = STAND[view][focus ? 'focus' : 'other']
    const { w, h, d } = system(game.system).case
    const scale = usual * Math.min(1, MOST.w / w, MOST.h / h)
    const shut = view === 'Bookshelf' && !focus
    const wide = Math.round((shut ? d : w) * scale)
    const high = Math.round(h * scale)
    const left = x
    x += wide + GAP[view][focus || i + 1 === index ? 1 : 0]
    return { game, focus, shut, left, top: floor - high, width: wide, height: high, scale }
  })
  const [at, last] = [row[index], row.at(-1)]
  if (!at || !last) return []
  const all = last.left + last.width
  const middle = width / 2 - (at.left + at.width / 2)
  const edge = width < SCREEN.width ? MARGIN / 2 : MARGIN
  const start =
    view === 'Showcase'
      ? middle
      : all <= width - 2 * edge
        ? (width - all) / 2
        : Math.min(edge, Math.max(width - edge - all, middle))
  return row
    .map((p) => ({ ...p, left: Math.round(p.left + start) }))
    .filter((p) => p.left < SCREEN.width && p.left + p.width > 0)
}

const shadow = (scale: number) => ({
  shadowColor: '#000000',
  shadowOffset: { width: Math.round(3 * scale), height: Math.round(5 * scale) },
  shadowOpacity: 0.55,
  shadowRadius: Math.round(7 * scale),
})

/** The side of a case: the sign of its console, and the title from the top down. */
export function Spine({
  game,
  width,
  height,
  rim,
}: {
  game: Game
  width: number
  height: number
  /** How much of the plastic there is to see around the print. */
  rim: number
}) {
  const { plastic, band } = system(game.system).case
  const { logo } = useLogo(game.system)
  const colours = printColours(game.system)
  const size = Math.min(24, Math.round(width * 0.5))
  const square = width - 2 * rim
  // As on the 3D shelf: a wide logo is turned, and has more room along the spine. Without one
  // there is none: the name of the console would not fit.
  const shape = logo ? logo.ratio / (logo.part ?? 1) : 0
  const turned = shape < 0.55 || shape > 1.7
  const along = Math.round(Math.min(height * 0.28, Math.max(2 * square, height * 0.2)))
  const sign = band && logo ? (turned ? along : square) : 0
  const above = sign ? 2 * rim + sign : 0
  const room = height - above - Math.round(height * (sign ? 0.05 : 0.11))
  return (
    <View
      style={{ width, height, backgroundColor: plastic }}
      className="overflow-hidden rounded-sm"
    >
      <View
        style={{
          position: 'absolute',
          left: rim,
          top: rim * 2,
          width: square,
          height: height - 4 * rim,
          backgroundGradient: {
            angle: 180,
            stops: [
              { offset: 0, color: colours.top },
              { offset: 1, color: colours.bottom },
            ],
          },
        }}
      />
      {band && sign ? (
        <View
          testID="spine-sign"
          className="absolute"
          style={{
            // Turned about its middle.
            left: rim + (square - sign) / 2,
            top: rim * 2 + (sign - square) / 2,
            width: sign,
            height: square,
            ...(turned && { transform: [{ rotate: '90deg' }] }),
          }}
        >
          <Strip
            id={game.system}
            band={{ ...band, at: 'top', centred: true, rule: undefined }}
            width={sign}
            height={square}
          />
        </View>
      ) : null}
      <Text
        testID="spine-title"
        numberOfLines={1}
        className="absolute text-center font-semibold text-white"
        style={{
          // Turned about its middle.
          left: (width - room) / 2,
          top: above + (height - above - width) / 2,
          width: room,
          height: width,
          lineHeight: width,
          fontSize: Math.max(
            SMALLEST,
            Math.min(size, Math.floor(room / textWidth(game.title, BOLD))),
          ),
          transform: [{ rotate: '90deg' }],
        }}
      >
        {game.title}
      </Text>
    </View>
  )
}

/** The disc of a game half way out of its case, which stands before it. */
export function FlatDisc({ game, left, top, width, height, scale }: Omit<FlatPlace, 'shut'>) {
  const { disc } = system(game.system).case
  if (!disc) return null
  const size = Math.round(disc * scale)
  const art = game.hero ?? game.cover
  /** Millimetres across, about the middle of the disc. */
  const circle = (across: number) => {
    const wide = Math.round(across * scale)
    const at = Math.round((size - wide) / 2)
    return { left: at, top: at, width: wide, height: wide, borderRadius: Math.round(wide / 2) }
  }
  return (
    <View
      testID="flat-disc"
      className="absolute overflow-hidden"
      style={{
        left: Math.round(left + width - size * (0.5 + DISC_INSIDE)),
        top: Math.round(top + (height - size) / 2),
        width: size,
        height: size,
        borderRadius: Math.round(size / 2),
        backgroundColor: printColours(game.system).top,
      }}
    >
      {art ? (
        <Image
          key={art}
          source={art}
          resizeMode="cover"
          className="absolute left-0 top-0"
          style={{ width: size, height: size }}
        />
      ) : null}
      <View
        className="absolute border-white/60"
        style={{ ...circle(disc), borderWidth: Math.max(1, Math.round(scale / 2)) }}
      />
      {/* The metal ring, the clear plastic in it, and the hole. */}
      <View className="absolute" style={{ ...circle(42), backgroundColor: '#a4aab2' }} />
      <View className="absolute" style={{ ...circle(33), backgroundColor: '#3c4148' }} />
      <View className="absolute" style={{ ...circle(15), backgroundColor: '#0a0d14' }} />
    </View>
  )
}

export function FlatCase({
  game,
  focus,
  left,
  top,
  width,
  height,
  scale,
  raised = true,
}: FlatPlace & {
  /** With a shadow. */
  raised?: boolean
}) {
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
        ...(raised && shadow(scale)),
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
 * The shelf without the 3D picture: the same cases in nearly the same places, drawn
 * flat by the interface itself. For when 3D is switched off or has failed.
 * Only shows: the page moves `index`. `aside`: a panel covers the right of the screen.
 */
export function FlatShelf({
  games,
  index,
  view,
  aside,
  pictures,
}: {
  games: Game[]
  index: number
  view: CaseView
  aside: boolean
  /** Whether the picture of the game is behind it. */
  pictures: boolean
}) {
  const game = games[index]
  const hero = pictures ? game?.hero : undefined
  const places = flatPlaces(games, index, view, aside ? LEFT_OVER : undefined)
  // A logo in the picture itself is all but gone where the page has text.
  const titled = game && isTitled(game)
  const text = titled ? '#070e1bf7' : '#070e1bcc'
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
          <Shade from={[0.1, '#070e1bd9']} to={[0.26, '#070e1b00']} />
          {view === 'Disc' ? (
            <>
              {/* The text is beside the case, and a row of covers below both. */}
              <Shade
                across
                from={[0.05, '#070e1bf2']}
                to={[0.95, titled ? '#070e1bcc' : '#070e1b8c']}
              />
              <Shade from={[0.62, '#070e1b00']} to={[0.86, '#070e1be6']} />
            </>
          ) : (
            <Shade from={[0.5, '#070e1b00']} to={[0.76, text]} />
          )}
        </>
      ) : game ? (
        // The colour of its box, as far as a page may have one.
        <Shade from={[0, `${printColours(game.system).top}80`]} to={[0.8, '#070e1b00']} />
      ) : null}
      {view === 'Disc' ? places.map((p) => <FlatDisc key={p.game.id} {...p} />) : null}
      {places.map((p) =>
        p.shut ? (
          <View key={p.game.id} className="absolute" style={{ left: p.left, top: p.top }}>
            <Spine {...p} rim={Math.max(2, Math.round(p.scale))} />
          </View>
        ) : (
          <FlatCase key={p.game.id} {...p} />
        ),
      )}
      {aside ? (
        <View testID="dimmed" className="absolute bottom-0 left-0 right-0 top-0 bg-[#070e1b66]" />
      ) : null}
    </View>
  )
}

type Stop = [offset: number, color: string]

/** From one colour to another, down the screen or across it. */
function Shade({ from, to, across = false }: { from: Stop; to: Stop; across?: boolean }) {
  const stops = [from, to].map(([offset, color]) => ({ offset, color }))
  return (
    <View
      style={{
        ...SCREEN,
        position: 'absolute',
        left: 0,
        top: 0,
        backgroundGradient: { angle: across ? 90 : 180, stops },
      }}
    />
  )
}
