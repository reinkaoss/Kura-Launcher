import {
  FocusScope,
  Image,
  type NativeHandle,
  Pressable,
  Text,
  useAppInfo,
  View,
} from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'
import { lastPlayed, playTime, progress } from '@/lib/stats'
import { isTile, system } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'
import { Controls } from './controls'
import { statuses } from './layout'
import { useLayout } from './layout-store'
import { Cover } from './library-view'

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
  const status = preferences.progress[game.id]
  const next = statuses[status ? statuses.indexOf(status) + 1 : 0] ?? statuses[0]
  const others = games
    .filter((other) => other.id !== game.id && other.system === game.system)
    .slice(0, 5)
  const platform = useAppInfo().platform
  const facts = [
    system(game.system).name,
    game.stock
      ? 'System app'
      : game.installed
        ? 'Installed'
        : platform === 'ps5'
          ? 'Not installed'
          : 'Preview',
    sample ? 'Sample stats' : '',
  ].filter(Boolean)
  return (
    <Overlay align="none" onBack={close} dim={false}>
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
        <View className="flex-1 gap-8 px-[96px] py-[64px]">
          <View className="flex-row items-center gap-[80px]">
            <Cover game={game} width={392} height={510} />
            <View className="flex-1 gap-5">
              <Text className="text-base text-white/80">{facts.join('    ·    ')}</Text>
              <View className="max-h-[148px] overflow-hidden">
                <Text className="text-4xl font-light text-white">{game.title}</Text>
              </View>
              {game.about ? (
                <View className="max-h-[72px] overflow-hidden">
                  <Text className="text-base text-white">{game.about}</Text>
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
                  <Button autoFocus onPress={play}>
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
                  variant="outline"
                  onPress={() =>
                    save({
                      ...preferences,
                      ratings: { ...preferences.ratings, [game.id]: (rating + 1) % 6 },
                    })
                  }
                >
                  {rating ? `My rating   ${rating} / 5` : 'Rate game'}
                </Button>
              </View>
            </View>
          </View>
          {others.length ? (
            <View className="gap-5">
              <Text className="text-xl font-light text-white">
                More on {system(game.system).name}
              </Text>
              <View className="flex-row gap-8">
                {others.map((other) => (
                  <Pressable
                    key={other.id}
                    onPress={() => choose(other)}
                    className="w-[300px] gap-3"
                  >
                    {({ focused }) => (
                      <>
                        <Cover game={other} width={160} height={208} active={focused} />
                        <Text numberOfLines={1} className="text-sm text-white">
                          {other.title}
                        </Text>
                      </>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <View className="flex-1 flex-row items-end justify-end">
            <Controls
              items={[
                { button: 'cross', label: 'Select' },
                { button: 'circle', label: 'Back' },
              ]}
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
