import { Text, useAppInfo, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { lastPlayed, playTime, type Stats } from '@/lib/stats'
import { isTile } from '@/lib/systems'

// The base branch can be built before the console reader lands.
type Reader = (game: Game) => { stats?: Stats; sample: boolean }
const readers = import.meta.glob<Reader>('../../lib/use-stats.ts', {
  eager: true,
  import: 'useStats',
})
const useStats = Object.values(readers)[0] ?? usePreview

function usePreview() {
  const { platform } = useAppInfo()
  if (platform === 'ps5') return { sample: false, stats: undefined }
  return {
    sample: true,
    stats: {
      playSeconds: 48960,
      lastPlayed: Date.now() - 86400000,
      trophies: { earned: 18, total: 42, platinum: 0, gold: 1, silver: 5, bronze: 12 },
    },
  }
}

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
    <View className="flex-row items-center gap-6">
      {entries.map(([label, value], i) => (
        <View key={label} className="flex-row items-center gap-6">
          {i ? <View className="h-[44px] w-[1px] bg-white/30" /> : null}
          <View>
            <Text className="text-xs text-white/80">{label}</Text>
            <Text className="text-base font-normal text-white">{value}</Text>
          </View>
        </View>
      ))}
      {sample ? <Text className="text-xs text-white/60">Sample</Text> : null}
    </View>
  )
}
