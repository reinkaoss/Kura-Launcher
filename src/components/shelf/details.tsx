import {
  FocusScope,
  Icon,
  Image,
  type NativeHandle,
  Pressable,
  Text,
  useAppInfo,
  View,
} from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { type Game, isTitled } from '@/lib/games'
import { cue } from '@/lib/sounds'
import { lastPlayed, playTime, progress } from '@/lib/stats'
import { isTile, printColours, type SystemId, system } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'
import { cn } from '@/lib/utils'
import { Controls } from './controls'
import { boxSize, Cover, CoverTitle, stance, standing } from './cover'
import { statuses } from './layout'
import { useLayout } from './layout-store'
import { Lines } from './lines'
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
        <View className="flex-1 items-center justify-center">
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
  const below = others.length ? firstCard : undefined
  const platform = useAppInfo().platform
  const facts = [
    genre,
    release && `First released ${release}`,
    game.installed ? 'Installed' : platform === 'ps5' ? 'Not installed' : 'Preview',
    sample ? 'Sample stats' : '',
  ].filter(Boolean)
  // A logo in the picture itself would be read through the buttons.
  const [middle, right] = isTitled(game) ? ['f0', 'e0'] : ['e0', 'a0']
  return (
    <Overlay align="none" onBack={editing ? () => setDraft(undefined) : close} dim={false}>
      <FocusScope {...focus} className="absolute bottom-0 left-0 right-0 top-0 bg-ps-bg">
        {game.hero ? <Artwork game={game} /> : null}
        <View
          className="absolute bottom-0 left-0 right-0 top-0"
          style={{
            backgroundGradient: game.hero
              ? {
                  angle: 90,
                  stops: [
                    { offset: 0, color: '#070e1bf7' },
                    { offset: 0.7, color: `#070e1b${middle}` },
                    { offset: 1, color: `#070e1b${right}` },
                  ],
                }
              : {
                  // The colour that the case brings to the shelf.
                  angle: 180,
                  stops: [
                    { offset: 0, color: `${printColours(game.system).bottom}cc` },
                    { offset: 0.8, color: '#070e1b00' },
                  ],
                },
          }}
        />
        <View className="flex-1 gap-8 px-[96px] pt-[64px]">
          <View className="flex-row items-start gap-[64px]">
            <Cover game={game} width={372} height={476} at="left" raised />
            <View className="min-h-[476px] flex-1 gap-5">
              <View className="flex-row items-center gap-5">
                <SystemBadge id={game.system} />
                <Text numberOfLines={1} className="flex-1 text-base text-white/95">
                  {facts.join('    ·    ')}
                </Text>
              </View>
              <Lines width={1280} size={56} className="font-light text-white">
                {game.title}
              </Lines>
              {game.story ? (
                <View className="max-h-[96px] max-w-[1180px] overflow-hidden">
                  <Text className="text-base text-white">{game.story}</Text>
                </View>
              ) : null}
              {stats ? (
                <View className="flex-row gap-12">
                  {stats.playSeconds != null ? (
                    <Fact label="Play time" value={playTime(stats.playSeconds)} />
                  ) : null}
                  {stats.lastPlayed != null ? (
                    <Fact label="Last played" value={lastPlayed(stats.lastPlayed, Date.now())} />
                  ) : null}
                  {trophies ? (
                    <Fact
                      label="Trophies"
                      value={`${trophies.earned} / ${trophies.total}   ·   ${progress(trophies)}%`}
                    />
                  ) : null}
                </View>
              ) : null}
              {trophies ? (
                <View className="gap-3">
                  <View className="h-[6px] w-[780px] overflow-hidden rounded-full bg-white/20">
                    <View
                      className="h-[6px] rounded-full bg-white"
                      style={{ width: 7.8 * progress(trophies) }}
                    />
                  </View>
                  <View className="flex-row gap-8">
                    {(['platinum', 'gold', 'silver', 'bronze'] as const).map((grade, i) => (
                      <View key={grade} className="flex-row items-center gap-2">
                        <View
                          className="h-[14px] w-[14px] rounded-full"
                          style={{
                            backgroundColor: ['#b8e6ff', '#ffcf71', '#c8cfd9', '#d99267'][i],
                          }}
                        />
                        <Text className="text-sm text-white">
                          {grade[0]?.toUpperCase()}
                          {grade.slice(1)} {trophies[grade]}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
              <View className="flex-row gap-5 pt-2">
                {canPlay ? (
                  // Not white by itself: here only the button in focus is.
                  <Button
                    ref={button}
                    autoFocus
                    variant="outline"
                    className={SOFT}
                    nextFocusDown={below}
                    onFocus={onButton}
                    onPress={play}
                  >
                    {isTile(game.system) ? 'Open' : 'Play Game'}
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
                    if (!editing || !['left', 'right', 'up', 'down', 'square'].includes(button))
                      return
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
                        className={
                          focused ? 'text-base text-ps-on-selection' : 'text-base text-white'
                        }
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
          </View>
          <View className="flex-row" style={{ gap: ROW.gap }}>
            {screenshots.length ? (
              <View className="gap-5">
                <Text className="text-xl font-light text-white">Screenshots</Text>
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
                <Text className="text-xl font-light text-white">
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
          <View className="absolute bottom-[30px] right-[96px]">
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
                      { button: 'circle', label: 'Back' },
                    ]
              }
            />
          </View>
        </View>
      </FocusScope>
    </Overlay>
  )
}
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className="text-base text-white/95">{label}</Text>
      <Text className="text-lg text-white">{value}</Text>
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
