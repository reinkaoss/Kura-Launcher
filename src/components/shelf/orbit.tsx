import { Image, Text, View } from '@prosperokit/react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Game } from '@/lib/games'
import { played, type Stats } from '@/lib/stats'
import { system } from '@/lib/systems'
import { textWidth, titleLines } from '@/lib/titles'
import { CORNER, FlatCase } from './flat-shelf'
import { Lines } from './lines'
import { Logo } from './logo'
import sky from './orbit.png'
import { FAR, GONE, orbitPlaces, RESTS, useOrbitMotion } from './orbit-motion'

const screen = { position: 'absolute', left: 0, top: 0, width: 1920, height: 1080 } as const
const colours = ['#9b5458', '#386ca2', '#705032', '#665194', '#358383', '#67457a']

/** A stable tint even without cached background pictures. */
function colour(id: string) {
  let hash = 0
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0
  return colours[hash % colours.length]
}

const Case = memo(FlatCase)
const FADE = 400

interface Scene {
  id?: string
  hero?: string
  /** The pictures that this one takes the place of, which may not be gone yet. */
  before: string[]
  /** There at once, and not after a fade. */
  sudden: boolean
}

/**
 * The colour of a game and its picture. They stay while the ring turns, and change once it
 * rests: with something new behind the cases, each frame of a turn is the whole screen.
 */
function Behind({
  game,
  tab,
  pictures,
  still,
}: {
  game?: Game
  tab: number
  pictures: boolean
  still: boolean
}) {
  const id = game?.id
  const hero = pictures ? game?.hero : undefined
  // The game that the ring has come to rest at, and what is shown behind it.
  const [rested, setRested] = useState({ tab, id })
  const [kept, setScene] = useState<Scene>({ id, hero, before: [], sudden: true })
  const other = rested.tab !== tab
  // An app that starts with an empty list has nothing to wait for.
  const blank = kept.sudden && kept.id === undefined
  const waits = !still && !blank && (other || (rested.id !== undefined && rested.id !== id))
  let scene = kept
  // Not in an effect: a panel that opens would move what is behind it a moment later.
  if (!waits) {
    if (other || rested.id !== id) setRested({ tab, id })
    if (scene.id !== id || scene.hero !== hero || (still && !scene.sudden)) {
      const before = [...scene.before, scene.hero].filter((p) => p && p !== hero) as string[]
      scene = { id, hero, before: still ? [] : before.slice(-2), sudden: still }
      setScene(scene)
    }
  }
  useEffect(() => {
    if (!waits) return
    const rest = () => setRested({ tab, id })
    const timer = setTimeout(rest, other ? RESTS.slide : RESTS.turn)
    return () => clearTimeout(timer)
  }, [waits, other, tab, id])
  return (
    <>
      <View
        style={{ ...screen, backgroundColor: colour(scene.id ?? '') }}
        transition={scene.sudden ? false : { duration: FADE, props: ['backgroundColor'] }}
      />
      <View
        style={{
          ...screen,
          backgroundGradient: {
            angle: 110,
            stops: [
              [0, '#b85424bc'],
              [0.54, '#4e215300'],
              [1, '#070f30cf'],
            ],
          },
        }}
      />
      {[...scene.before, scene.hero].map((source) =>
        source ? (
          <Picture
            key={source}
            source={source}
            shown={source === scene.hero}
            still={scene.sudden}
          />
        ) : null,
      )}
    </>
  )
}

function Picture({ source, shown, still }: { source: string; shown: boolean; still: boolean }) {
  // It comes from nothing, so there has to be one frame of that.
  const [ready, setReady] = useState(still)
  useEffect(() => setReady(true), [])
  return (
    <Image
      source={source}
      resizeMode="cover"
      style={{ ...screen, opacity: shown && ready ? 0.32 : 0 }}
      transition={still ? false : { duration: FADE, props: ['opacity'] }}
    />
  )
}

function Ring({
  games,
  position,
  entrance,
  shift,
}: {
  games: Game[]
  position: number
  entrance: number
  shift: number
}) {
  return (
    <View
      style={{
        ...screen,
        opacity: Math.max(0, 1 - Math.abs(shift) / GONE),
        transform: [{ translateY: shift }],
      }}
    >
      {orbitPlaces(games, position, entrance).map(
        ({ game, x, y, zoom, width, height, scale, opacity, dark, tilt }) => (
          <View
            key={game.id}
            style={{
              position: 'absolute',
              width,
              height,
              left: x - width / 2,
              top: y - height / 2,
              opacity,
              transform: [{ scale: zoom }, { rotate: `${tilt}deg` }],
            }}
          >
            <Case
              game={game}
              focus
              left={0}
              top={0}
              width={width}
              height={height}
              scale={scale}
              shut={false}
              raised={zoom > FAR}
            />
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width,
                height,
                borderRadius: Math.round((system(game.system).case.radius ?? CORNER) * scale),
                // About what would show through it, were it clear instead.
                backgroundColor: '#1c2032',
                opacity: dark,
              }}
            />
          </View>
        ),
      )}
    </View>
  )
}

export function Orbit({
  games,
  index,
  pictures,
  aside,
  reduced,
  mini = false,
  tab = 0,
  way = 1,
}: {
  games: Game[]
  index: number
  pictures: boolean
  aside: boolean
  reduced: boolean
  mini?: boolean
  tab?: number
  /** 1 for Right and -1 for Left. */
  way?: number
}) {
  const still = reduced || mini || aside
  const rings = useOrbitMotion(games, index, tab, way, still)
  return (
    <View
      testID="orbit"
      style={{
        ...screen,
        ...(mini ? { left: -619, top: -338, transform: [{ scale: 0.48 }] } : {}),
      }}
    >
      <Behind game={games[index]} tab={tab} pictures={pictures} still={still} />
      <View
        style={{
          ...screen,
          backgroundGradient: {
            angle: 180,
            stops: [
              [0, '#050710c9'],
              [0.38, '#08081916'],
              [0.62, '#05061632'],
              [0.9, '#03030bf5'],
              [1, '#030309'],
            ],
          },
        }}
      />
      <View
        style={{
          ...screen,
          // No wider than it shows, as the cases are beside it.
          width: 998,
          backgroundGradient: {
            angle: 90,
            stops: [
              [0, '#06051180'],
              [0.5, '#0805134a'],
              [1, '#09051300'],
            ],
          },
        }}
      />
      <View
        style={aside ? { ...screen, left: -218, top: -2, transform: [{ scale: 0.44 }] } : screen}
      >
        <Image source={sky} resizeMode="stretch" style={screen} />
        {rings.map(({ slot, ...ring }) => (
          <Ring key={slot} {...ring} />
        ))}
      </View>
    </View>
  )
}

const width = 535
function OrbitTitle({ title }: { title: string }) {
  let size = 90
  while (size > 42 && titleLines(title, width, size).some((line) => textWidth(line, size) > width))
    size -= 4
  return (
    <View testID="title">
      {titleLines(title, width, size).map((line, i) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed title lines
          key={i}
          numberOfLines={1}
          className="text-white font-light"
          style={{ width, fontSize: size, lineHeight: Math.round(size * 1.09) }}
        >
          {line}
        </Text>
      ))}
    </View>
  )
}

function Figure({ value, unit, label }: { value: string; unit: string; label: string }) {
  return (
    <View>
      <View className="flex-row items-baseline gap-2">
        <Text className="text-white text-[46px] font-light">{value}</Text>
        <Text className="text-white/85 text-[26px]">{unit}</Text>
      </View>
      <Text className="text-white/80 text-[24px]">{label}</Text>
    </View>
  )
}

interface Info {
  game: Game
  logo: boolean
  description: boolean
  stats?: Stats
  notes: string[]
}

/** Fade the last readable title out before revealing the incoming game's stats. */
export function OrbitInfo(info: Info & { shown: boolean; reduced: boolean }) {
  const { shown, reduced } = info
  const previous = useRef(info)
  useLayoutEffect(() => {
    if (shown) previous.current = info
  }, [shown, info])
  return (
    <View
      className="absolute left-0 top-0"
      style={{ opacity: shown ? 1 : 0 }}
      transition={reduced ? false : { duration: shown ? 180 : 120, props: ['opacity'] }}
    >
      <Caption {...(shown || reduced ? info : previous.current)} />
    </View>
  )
}

function Caption({ game, logo, description, stats, notes }: Info) {
  const [time, unit] = played(stats?.playSeconds ?? 0)?.split(' ') ?? []
  const trophies = stats?.trophies
  const title = <OrbitTitle title={game.title} />
  return (
    <View
      testID="info"
      className="absolute left-[96px] top-[445px] w-[535px] h-[460px] justify-end gap-5"
    >
      {logo && game.logo ? (
        <Logo key={game.logo} source={game.logo}>
          {title}
        </Logo>
      ) : (
        title
      )}
      {description && game.about ? (
        <Lines width={width} size={26} className="text-white/90">
          {game.about}
        </Lines>
      ) : null}
      <View className="flex-row items-center gap-6">
        {time && unit ? <Figure value={time} unit={unit} label="Played" /> : null}
        {trophies?.total ? (
          <>
            <View className="w-[72px] h-[72px] rounded-full border-2 border-white/60" />
            <Figure
              value={String(trophies.earned)}
              unit={`of ${trophies.total}`}
              label="Trophies"
            />
          </>
        ) : null}
        {notes.length ? (
          <Text numberOfLines={1} className="text-[22px] text-white/80 flex-shrink">
            {notes.join(' · ')}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
