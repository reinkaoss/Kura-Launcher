import { Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { lastPlayed, playTime } from '@/lib/stats'
import { isTile } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'

/** Beside a list. Its trophies are below, with the title. */
export function Figures({ game }: { game: Game }) {
  const { stats } = useStats(game)
  if (!stats || isTile(game.system)) return null
  const { playSeconds, lastPlayed: when } = stats
  const entries = [
    ['Play time', playSeconds == null ? undefined : playTime(playSeconds)],
    ['Last played', when == null ? undefined : lastPlayed(when, Date.now())],
  ].filter(([, value]) => value != null)
  if (!entries.length) return null
  return (
    <View className="flex-row gap-[56px]">
      {entries.map(([label, value]) => (
        <View key={label}>
          <Text className="text-[22px] font-medium text-white/70">{label}</Text>
          <Text numberOfLines={1} className="text-[28px] font-semibold text-white">
            {value}
          </Text>
        </View>
      ))}
    </View>
  )
}
