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
import type { Game } from '@/lib/games'
import { lastPlayed, playTime, progress } from '@/lib/stats'
import { isTile, type SystemId, system } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'
import { Controls } from './controls'
import { Cover, CoverTitle } from './cover'
import { statuses } from './layout'
import { useLayout } from './layout-store'
import { SystemBadge } from './system-badge'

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
/** All of them are for one system, so a card is as wide as that system's boxes are. */
function cardWidth(id: SystemId): number {
  const { w, h } = system(id).case
  return Math.round(Math.min(250, Math.max(150, 0.9 * ROW.height * (w / h))))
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
  const next = statuses[status ? statuses.indexOf(status) + 1 : 0] ?? statuses[0]
  const card = cardWidth(game.system)
  const others = games
    .filter((other) => other.id !== game.id && other.system === game.system)
    .slice(0, Math.floor((ROW.width + ROW.gap) / (card + ROW.gap)))
  const platform = useAppInfo().platform
  const facts = [
    game.installed ? 'Installed' : platform === 'ps5' ? 'Not installed' : 'Preview',
    sample ? 'Sample stats' : '',
  ].filter(Boolean)
  return (
    <Overlay align="none" onBack={editing ? () => setDraft(undefined) : close} dim={false}>
      <FocusScope {...focus} className="absolute bottom-0 left-0 right-0 top-0 bg-ps-bg">
        {game.hero ? <Artwork game={game} /> : null}
        <View
          className="absolute bottom-0 left-0 right-0 top-0"
          style={{
            backgroundGradient: {
              angle: 90,
              stops: [
                { offset: 0, color: '#070e1bf7' },
                { offset: 1, color: '#070e1ba0' },
              ],
            },
          }}
        />
        <View className="flex-1 gap-8 px-[96px] pt-[64px]">
          <View className="flex-row items-center gap-[64px]">
            <Cover game={game} width={372} height={476} at="left" raised />
            <View className="flex-1 gap-5">
              <View className="flex-row items-center gap-5">
                <SystemBadge id={game.system} />
                <Text className="text-base text-white/80">{facts.join('    ·    ')}</Text>
              </View>
              <View className="max-h-[148px] overflow-hidden">
                <Text className="text-4xl font-light text-white">{game.title}</Text>
              </View>
              {game.story ? (
                <View className="max-h-[96px] max-w-[1080px] overflow-hidden">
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
                  <Button autoFocus variant="outline" onPress={play}>
                    {isTile(game.system) ? 'Open' : 'Play Game'}
                  </Button>
                ) : null}
                <Button
                  autoFocus={!canPlay}
                  variant="outline"
                  onPress={() =>
                    save({ ...preferences, progress: { ...preferences.progress, [game.id]: next } })
                  }
                >
                  {status ?? 'Set status'}
                </Button>
                <Button
                  testID="game-rating"
                  variant="outline"
                  ref={ratingButton}
                  nextFocusLeft={lock}
                  nextFocusRight={lock}
                  nextFocusUp={lock}
                  nextFocusDown={lock}
                  onBlur={() => setDraft(undefined)}
                  onKey={(e) => {
                    const { button, phase } = e.nativeEvent
                    if (!editing || !['left', 'right', 'up', 'down', 'square'].includes(button))
                      return
                    e.preventDefault()
                    e.stopPropagation()
                    if (phase !== 'down') return
                    if (button === 'square') setDraft(0)
                    if (button === 'left') setDraft(Math.max(0, draft - 1))
                    if (button === 'right') setDraft(Math.min(5, draft + 1))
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
                            : 'Rate game'}
                      </Text>
                      <Stars rating={draft ?? rating} focused={focused} />
                    </>
                  )}
                </Button>
              </View>
            </View>
          </View>
          {others.length ? (
            <View className="gap-5">
              <Text className="text-xl font-light text-white">
                More on {system(game.system).name}
              </Text>
              <View className="flex-row" style={{ gap: ROW.gap }}>
                {others.map((other) => (
                  <Pressable
                    key={other.id}
                    testID={`more-${other.id}`}
                    onPress={() => choose(other)}
                    className="gap-3 opacity-80 transition-all duration-150 focus:scale-[1.08] focus:opacity-100"
                  >
                    {({ focused }) => (
                      <>
                        <Cover
                          game={other}
                          width={card}
                          height={ROW.height}
                          at="floor"
                          raised={focused}
                        />
                        <CoverTitle width={card} bright={focused}>
                          {other.title}
                        </CoverTitle>
                      </>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <View className="absolute bottom-[40px] right-[96px]">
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
      <Text className="text-sm text-white/80">{label}</Text>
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
