import { Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { lastPlayed, playTime } from '@/lib/stats'
import { isTile } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { useStats } from '@/lib/use-stats'

/** In the order they have on the page of a game. */
export function Figures({ game }: { game: Game }) {
  const { stats } = useStats(game)
  if (!stats || isTile(game.system)) return null
  const { playSeconds, trophies, lastPlayed: when } = stats
  const entries = [
    ['Play time', playSeconds == null ? undefined : playTime(playSeconds)],
    ['Last played', when == null ? undefined : lastPlayed(when, Date.now())],
    ['Trophies', trophies && `${trophies.earned} / ${trophies.total}`],
  ].filter(([, value]) => value != null)
  if (!entries.length) return null
  return (
    <View className="flex-row items-center">
      {entries.map(([label, value], i) => (
        <View key={label} className="flex-row items-center">
          {i ? <View className="h-[54px] w-[1px] bg-white/30" /> : null}
          <View className="w-[206px] items-center">
            <Text className="text-base text-white/95">{label}</Text>
            <Text
              numberOfLines={1}
              className="font-semibold text-white"
              style={{
                lineHeight: 38,
                fontSize: Math.min(28, Math.floor(184 / textWidth(value ?? '', 1))),
              }}
            >
              {value}
            </Text>
          </View>
        </View>
      ))}
    </View>
  )
}
