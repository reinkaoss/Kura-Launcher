import { Image, Text, View } from '@prosperokit/react'
import { memo, useLayoutEffect, useRef } from 'react'
import type { Game } from '@/lib/games'
import { played, type Stats } from '@/lib/stats'
import { textWidth, titleLines } from '@/lib/titles'
import { FlatCase } from './flat-shelf'
import { Lines } from './lines'
import { Logo } from './logo'
import sky from './orbit.png'
import { orbitPlaces, useOrbitMotion } from './orbit-motion'

const screen = { position: 'absolute', left: 0, top: 0, width: 1920, height: 1080 } as const
const colours = ['#9b5458', '#386ca2', '#705032', '#665194', '#358383', '#67457a']

/** A stable tint even without cached background pictures. */
function colour(id: string) {
  let hash = 0
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0
  return colours[hash % colours.length]
}

const Case = memo(FlatCase)

function Ring({
  games,
  position,
  entrance = 1,
  shift = 0,
}: {
  games: Game[]
  position: number
  entrance?: number
  shift?: number
}) {
  return (
    <View
      style={{
        ...screen,
        opacity: Math.max(0, 1 - Math.abs(shift) / 960),
        transform: [{ translateY: shift }],
      }}
    >
      {orbitPlaces(games, position, entrance).map(
        ({ game, distance, x, y, zoom, width, height, scale, opacity, tilt }) => (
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
            />
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width,
                height,
                backgroundColor: '#000000',
                opacity: Math.min(0.3, distance * 0.23),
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
  const { position, entrance, shift, previous } = useOrbitMotion(
    games,
    index,
    tab,
    way,
    reduced || mini || aside,
  )
  const game = games[index]
  const hero = pictures ? game?.hero : undefined
  return (
    <View
      testID="orbit"
      style={{
        ...screen,
        ...(mini ? { left: -619, top: -338, transform: [{ scale: 0.48 }] } : {}),
      }}
    >
      <View
        style={{ ...screen, backgroundColor: colour(game?.id ?? '') }}
        transition={reduced ? false : { duration: 500, props: ['backgroundColor'] }}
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
      {hero ? (
        <Image key={hero} source={hero} resizeMode="cover" style={{ ...screen, opacity: 0.32 }} />
      ) : null}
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
          backgroundGradient: {
            angle: 90,
            stops: [
              [0, '#06051180'],
              [0.26, '#0805134a'],
              [0.52, '#09051300'],
            ],
          },
        }}
      />
      <View
        style={aside ? { ...screen, left: -218, top: -2, transform: [{ scale: 0.44 }] } : screen}
      >
        <Image source={sky} resizeMode="stretch" style={screen} />
        {previous ? (
          <Ring
            key={previous.tab}
            games={previous.games}
            position={previous.index}
            shift={shift - Math.sign(tab - previous.tab) * 1000}
          />
        ) : null}
        <Ring key={tab} games={games} position={position} entrance={entrance} shift={shift} />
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
