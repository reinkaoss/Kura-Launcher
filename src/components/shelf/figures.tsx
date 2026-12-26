import { Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { lastPlayed, playTime } from '@/lib/stats'
import { isTile } from '@/lib/systems'
import { useStats } from '@/lib/use-stats'

export function Figures({ game }: { game: Game }) {
  const { stats, sample } = useStats(game)
  if (!stats || isTile(game.system)) return null
  const { playSeconds, trophies, lastPlayed: when } = stats
  const entries = [
    ['Play time', playSeconds == null ? undefined : playTime(playSeconds)],
    ['Trophies', trophies && `${trophies.earned} / ${trophies.total}`],
    ['Last played', when == null ? undefined : lastPlayed(when, Date.now())],
  ].filter(([, value]) => value != null)
  if (!entries.length) return null
  return (
    <View className="items-center gap-1">
      <View className="flex-row items-center">
        {entries.map(([label, value], i) => (
          <View key={label} className="flex-row items-center">
            {i ? <View className="h-[44px] w-[1px] bg-white/30" /> : null}
            <View className="w-[206px] items-center">
              <Text className="text-xs text-white/80">{label}</Text>
              <Text className="text-base font-normal text-white">{value}</Text>
            </View>
          </View>
        ))}
      </View>
      {sample ? <Text className="text-xs text-white/60">Sample stats</Text> : null}
    </View>
  )
}
