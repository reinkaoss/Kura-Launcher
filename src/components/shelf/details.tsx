import {
  FocusScope,
  Icon,
  Image,
  type KeyPayload,
  type NativeHandle,
  Pressable,
  Text,
  useAppInfo,
  usePadButton,
  View,
} from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { type Game, isTitled } from '@/lib/games'
import { cue } from '@/lib/sounds'
import { lastPlayed, playTime, progress, type Trophies } from '@/lib/stats'
import { isTile, printColours, type SystemId, system } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'
import { cn } from '@/lib/utils'
import { Controls } from './controls'
import { boxSize, Cover, CoverTitle, stance, standing } from './cover'
import { COLOURS, Cup, GRADES } from './facts'
import { statuses } from './layout'
import { useLayout } from './layout-store'
import { Lines } from './lines'
import { Logo } from './logo'
import { SystemBadge } from './system-badge'
import { useExtras } from './use-extras'

export function Artwork({ game }: { game: Game }) {
  return (
    <View className="absolute bottom-0 left-0 right-0 top-0 bg-ps-bg">
      {game.hero ? (
        <Image
          key={game.hero}
          source={game.hero}
          resizeMode="cover"
          style={{ width: 1920, height: 1080 }}
        />
      ) : (
        // Clear of the text, which begins at the left.
        <View className="flex-1 items-end justify-center pr-[140px]">
          <Cover game={game} width={544} height={710} />
        </View>
      )}
    </View>
  )
}

/** The row of other games, from one margin of the screen to the other. */
const ROW = { width: 1920 - 2 * 96, height: 212, gap: 28 }
/** The least a title needs. */
const NARROW = 128
/** All of them are for one system, so a card is as wide as that system's boxes are. */
const cardWidth = (id: SystemId) => Math.max(NARROW, boxSize(id, 250, ROW.height).width)

/** A button that is seen on any picture, and white only while it has the focus. */
const SOFT = 'border-transparent bg-white/15 focus:border-transparent focus:bg-ps-selection'

/** The engine repeats a direction after 350 ms, and then every 80 ms. */
const FIRST_REPEAT_MS = 400
const NEXT_REPEAT_MS = 200

/** Whether Down may still be held from before this was opened, which it can be opened with. */
function useHeldDown() {
  const [held, setHeld] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const releaseIn = (ms: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setHeld(false), ms)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it opens
  useEffect(() => {
    releaseIn(FIRST_REPEAT_MS)
    return () => clearTimeout(timer.current)
  }, [])
  usePadButton(
    'down',
    (e) => {
      if (held) releaseIn((e.nativeEvent as KeyPayload).phase === 'up' ? 0 : NEXT_REPEAT_MS)
    },
    { phase: 'both' },
  )
  return held
}

interface Props {
  game: Game
  games: Game[]
  anchor: RefObject<NativeHandle | null>
  close: () => void
  choose: (game: Game) => void
  play: () => void
  canPlay: boolean
}
export function Details({ game, games, anchor, close, choose, play, canPlay }: Props) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const { preferences, save } = useLayout()
  const { stats, sample } = useStats(game)
  const trophies = stats?.trophies
  const rating = preferences.ratings[game.id] ?? 0
  const [draft, setDraft] = useState<number>()
  const ratingButton = useRef<NativeHandle>(null)
  const editing = draft !== undefined
  const lock = editing ? ratingButton : undefined
  const status = preferences.progress[game.id]
  // After the last one there is none again.
  const setStatus = () => {
    const { [game.id]: _, ...progress } = preferences.progress
    const next = statuses[status ? statuses.indexOf(status) + 1 : 0]
    save({ ...preferences, progress: next ? { ...progress, [game.id]: next } : progress })
  }
  const { genre, release, screenshots } = useExtras(game)
  const card = cardWidth(game.system)
  const stripWidth = screenshots.length * (376 + ROW.gap)
  // Those after this one first, then round to the start, so that all of them come by.
  const same = games.filter((other) => other.system === game.system)
  const here = same.findIndex((other) => other.id === game.id)
  const others = [...same.slice(here + 1), ...same.slice(0, Math.max(0, here))].slice(
    0,
    Math.floor((ROW.width - stripWidth + ROW.gap) / (card + ROW.gap)),
  )
  /** Whether one of the other games has the focus, and not a button. */
  const [among, setAmong] = useState(false)
  const onButton = () => setAmong(false)
  const button = useRef<NativeHandle>(null)
  const firstCard = useRef<NativeHandle>(null)
  const lastCard = useRef<NativeHandle>(null)
  const held = useHeldDown()
  const below = held ? button : others.length ? firstCard : undefined
  const platform = useAppInfo().platform
  const facts = [
    genre,
    release && `First released ${release}`,
    game.installed ? 'Installed' : platform === 'ps5' ? 'Not installed' : 'Preview',
    sample ? 'Sample stats' : '',
  ].filter(Boolean)
  const figures = [
    stats?.playSeconds != null && `Play time ${playTime(stats.playSeconds)}`,
    stats?.lastPlayed != null && `Last played ${lastPlayed(stats.lastPlayed, Date.now())}`,
  ].filter(Boolean)
  /**
   * The trophies stand where the other games are, until one of those has the focus. With no
   * other game nothing would ever make room for the screenshots.
   */
  const covered = among || (!others.length && screenshots.length > 0)
  const cups = trophies && trophies.total > 0 && !covered ? trophies : undefined
  // A logo in the picture itself would be read through the buttons.
  const [left, middle] = isTitled(game) ? ['fa', 'e6'] : ['f2', '8c']
  const title = (
    <View testID="details-title">
      <Lines width={WIDTH} size={56} bold className="text-white">
        {game.title}
      </Lines>
    </View>
  )
  return (
    <Overlay align="none" onBack={editing ? () => setDraft(undefined) : close} dim={false}>
      <FocusScope {...focus} className="absolute bottom-0 left-0 right-0 top-0 bg-ps-bg">
        {game.hero ? <Artwork game={game} /> : null}
        <Shade
          angle={game.hero ? 90 : 180}
          stops={
            game.hero
              ? [
                  [0, `#070e1b${left}`],
                  [0.34, `#070e1b${middle}`],
                  [0.62, isTitled(game) ? '#070e1b99' : '#070e1b33'],
                  [1, '#070e1b00'],
                ]
              : // The colour that the case brings to the shelf.
                [
                  [0, `${printColours(game.system).bottom}cc`],
                  [0.8, '#070e1b00'],
                ]
          }
        />
        {game.hero ? (
          // Behind the trophies and the other games, which go all the way across.
          <Shade
            angle={180}
            stops={[
              [0.4, '#070e1b00'],
              [0.62, '#070e1bd9'],
              [1, '#070e1bf2'],
            ]}
          />
        ) : (
          <View className="absolute right-[220px] top-[72px]">
            <Cover game={game} width={440} height={420} raised />
          </View>
        )}
        <View className="absolute left-[96px] top-[64px] h-[452px] justify-end">
          {game.logo ? (
            <Logo key={game.logo} source={game.logo} room={{ width: 560, height: 170 }}>
              {title}
            </Logo>
          ) : (
            title
          )}
          <View className="mt-[24px] flex-row items-center gap-[24px]">
            <SystemBadge id={game.system} />
            <Text numberOfLines={1} className="text-[24px] font-medium text-white/85">
              {facts.join('   ·   ')}
            </Text>
          </View>
          {game.story || game.about ? (
            <View className="mt-[16px]">
              <Lines width={WIDTH} size={26} className="font-medium text-white/90">
                {game.story ?? game.about}
              </Lines>
            </View>
          ) : null}
          {figures.length ? (
            <Text className="mt-[12px] text-[24px] font-semibold text-white">
              {figures.join('   ·   ')}
            </Text>
          ) : null}
          <View className="mt-[20px] flex-row gap-5">
            {canPlay ? (
              // Not white by itself: here only the button in focus is.
              <Button
                ref={button}
                testID="game-play"
                autoFocus
                variant="outline"
                className={SOFT}
                nextFocusDown={below}
                onFocus={onButton}
                onPress={play}
              >
                {isTile(game.system) ? 'Open' : 'Play'}
              </Button>
            ) : null}
            <Button
              ref={canPlay ? undefined : button}
              testID="game-status"
              autoFocus={!canPlay}
              variant="outline"
              // The longest one fits, so that the next button stays where it is.
              className={cn(SOFT, 'min-w-[282px]')}
              nextFocusDown={below}
              onFocus={onButton}
              onPress={setStatus}
            >
              {status ? `Status: ${status}` : 'Set status'}
            </Button>
            <Button
              testID="game-rating"
              variant="outline"
              className={cn(SOFT, 'min-w-[412px]')}
              ref={ratingButton}
              nextFocusLeft={lock}
              nextFocusRight={ratingButton}
              nextFocusUp={lock}
              nextFocusDown={lock ?? below}
              onFocus={onButton}
              onBlur={() => setDraft(undefined)}
              onKey={(e) => {
                const { button, phase } = e.nativeEvent
                if (!editing || !['left', 'right', 'up', 'down', 'square'].includes(button)) return
                e.preventDefault()
                e.stopPropagation()
                if (phase !== 'down') return
                let next = draft
                if (button === 'square') next = 0
                if (button === 'left') next = Math.max(0, draft - 1)
                if (button === 'right') next = Math.min(5, draft + 1)
                cue(next === draft ? 'edge' : 'move')
                setDraft(next)
              }}
              onPress={() => {
                if (!editing) return setDraft(rating || 1)
                save({ ...preferences, ratings: { ...preferences.ratings, [game.id]: draft } })
                setDraft(undefined)
              }}
            >
              {({ focused }) => (
                <>
                  <Text
                    className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                  >
                    {editing
                      ? draft
                        ? 'Choose rating'
                        : 'No rating'
                      : rating
                        ? 'My rating'
                        : isTile(game.system)
                          ? 'Rate app'
                          : 'Rate game'}
                  </Text>
                  <Stars rating={draft ?? rating} focused={focused} />
                </>
              )}
            </Button>
          </View>
        </View>
        {cups ? <TrophyTable trophies={cups} /> : null}
        <View
          className={cn('absolute left-[96px] top-[548px] flex-row', cups && 'opacity-0')}
          style={{ gap: ROW.gap }}
        >
          {screenshots.length ? (
            <View className="gap-5">
              <Text className="text-xl font-bold text-white">Screenshots</Text>
              <View className="flex-row" style={{ gap: ROW.gap }}>
                {screenshots.map((uri) => (
                  <Image
                    key={uri}
                    source={uri}
                    resizeMode="contain"
                    style={{ width: 376, height: ROW.height }}
                  />
                ))}
              </View>
            </View>
          ) : null}
          {others.length ? (
            <View className="gap-5">
              <Text className="text-xl font-bold text-white">
                More on {system(game.system).name}
              </Text>
              <View className="flex-row" style={{ gap: ROW.gap }}>
                {others.map((other, i) => (
                  <Pressable
                    key={other.id}
                    ref={(handle) => {
                      if (i === 0) firstCard.current = handle
                      if (i === others.length - 1) lastCard.current = handle
                    }}
                    testID={`more-${other.id}`}
                    nextFocusUp={button}
                    // At the ends it stays, instead of going to a button far above.
                    nextFocusLeft={i === 0 ? firstCard : undefined}
                    nextFocusRight={i === others.length - 1 ? lastCard : undefined}
                    onFocus={() => setAmong(true)}
                    onPress={() => choose(other)}
                  >
                    {({ focused }) => (
                      <View className={stance(standing(focused, among))} style={{ gap: 12 }}>
                        <Cover
                          game={other}
                          width={card}
                          height={ROW.height}
                          at="base"
                          raised={focused}
                        />
                        <CoverTitle width={card} most={3} left>
                          {other.title}
                        </CoverTitle>
                      </View>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </View>
        <View className="absolute bottom-[36px] right-[96px]">
          <Controls
            items={
              editing
                ? [
                    { button: 'left', label: 'Less' },
                    { button: 'right', label: 'More' },
                    { button: 'square', label: 'Clear' },
                    { button: 'cross', label: 'Save' },
                    { button: 'circle', label: 'Cancel' },
                  ]
                : [
                    { button: 'cross', label: 'Select' },
                    ...(cups && others.length
                      ? [{ button: 'down' as const, label: 'More games' }]
                      : []),
                    { button: 'circle', label: 'Back' },
                  ]
            }
          />
        </View>
      </FocusScope>
    </Overlay>
  )
}
/** The width of the text beside the picture. */
const WIDTH = 820

/** A colour over the whole screen that runs out at one side. */
export function Shade({ angle, stops }: { angle: number; stops: [number, string][] }) {
  return (
    <View
      className="absolute bottom-0 left-0 right-0 top-0"
      style={{
        backgroundGradient: { angle, stops: stops.map(([offset, color]) => ({ offset, color })) },
      }}
    />
  )
}

function Bar({ width, share, color }: { width: number; share: number; color: string }) {
  return (
    <View className="h-[8px] overflow-hidden rounded-full bg-white/20" style={{ width }}>
      <View
        className="h-[8px] rounded-full"
        style={{ width: Math.round(width * Math.min(1, share)), backgroundColor: color }}
      />
    </View>
  )
}

/** How many trophies there are, all of them and of each grade. */
function TrophyTable({ trophies }: { trophies: Trophies }) {
  const { earned, total, totals } = trophies
  const share = progress(trophies, totals)
  return (
    <View testID="trophy-table" className="absolute left-[96px] right-[96px] top-[548px]">
      <View className="h-[56px] flex-row items-center gap-[28px]">
        <Text className="text-[36px] font-bold text-white">Trophies</Text>
        <Text className="text-[26px] font-medium text-white/85">
          {earned} of {total}
        </Text>
        <Bar width={320} share={share / 100} color="#ffffff" />
        <Text className="text-[26px] font-medium text-white/85">{share}%</Text>
      </View>
      {GRADES.map((grade) => {
        const all = totals?.[grade]
        return (
          <View
            key={grade}
            className="mt-[6px] h-[80px] flex-row items-center border-t border-white/20"
          >
            <View className="w-[84px]">
              <Cup grade={grade} height={52} />
            </View>
            <Text className="w-[400px] text-[28px] font-semibold text-white">
              {grade[0]?.toUpperCase()}
              {grade.slice(1)}
            </Text>
            {all ? <Bar width={720} share={trophies[grade] / all} color={COLOURS[grade]} /> : null}
            <Text className="flex-1 text-right text-[28px] font-semibold text-white">
              {all === undefined ? trophies[grade] : `${trophies[grade]} of ${all}`}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function Stars({ rating, focused }: { rating: number; focused: boolean }) {
  return (
    <View className="flex-row gap-1">
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= rating
        return (
          <Icon
            key={n}
            size={30}
            icon={{
              viewBox: [24, 24],
              paths: [
                {
                  d: 'M12 2 L15 8.4 L22 9.4 L17 14.4 L18.2 21.5 L12 18.1 L5.8 21.5 L7 14.4 L2 9.4 L9 8.4 Z',
                  fill: filled ? 'currentColor' : 'none',
                  stroke: 'currentColor',
                  strokeWidth: 1.6,
                  lineJoin: 'round',
                },
              ],
            }}
            color={filled ? (focused ? '#ad6500' : '#ffcf58') : focused ? '#687689' : '#bec8da'}
          />
        )
      })}
    </View>
  )
}
