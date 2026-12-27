import { Image, Text, View } from '@prosperokit/react'
import { useState } from 'react'
import { type SystemId, system } from '@/lib/systems'

// Local PNGs take priority. Otherwise show the logo region of a known, cached
// box scan. Coordinates are specific to these prints, never arbitrary covers.
const prints = {
  ps5: ['ps5-astro-bot--box.jpg', 229, 285, 2, 1, 110, 28],
  ps4: ['ps4-bloodborne--box.jpg', 229, 285, 2, 1, 112, 30],
  switch: ['switch-super-mario-odyssey--box.jpg', 175, 285, 1, 1, 37, 36],
  switch2: ['switch2-mario-kart-world--box.jpg', 174, 285, 61, 1, 52, 35],
  n64: ['n64-super-mario-64.png', 285, 198, 239, 7, 37, 33],
} as const

const missing = new Set<string>()

export function SystemBadge({ id }: { id: SystemId }) {
  const [, refresh] = useState(0)
  const local = `data://logos/${id}.png`
  const print = prints[id as keyof typeof prints]
  const fallback = print && `data://covers/${print[0]}`
  const source = !missing.has(local)
    ? local
    : fallback && !missing.has(fallback)
      ? fallback
      : undefined
  if (!source)
    return (
      <View className="rounded-md bg-white px-3 py-1">
        <Text className="text-sm font-bold text-ps-on-selection">{system(id).short}</Text>
      </View>
    )
  const fail = () => {
    missing.add(source)
    refresh((n) => n + 1)
  }
  const height = id === 'ps4' || id === 'ps5' ? 36 : 54
  if (source === local || !print)
    return (
      <View className="overflow-hidden rounded-md">
        <Image
          key={source}
          source={source}
          resizeMode="contain"
          onError={fail}
          style={{
            width: id === 'switch2' ? 80 : id === 'switch' || id === 'n64' ? 54 : 140,
            height,
          }}
        />
      </View>
    )
  const [, w, h, x, y, width, regionHeight] = print
  const scale = height / regionHeight
  return (
    <View className="overflow-hidden rounded-md" style={{ width: width * scale, height }}>
      <Image
        key={source}
        source={source}
        resizeMode="stretch"
        onError={fail}
        style={{
          position: 'absolute',
          left: -x * scale,
          top: -y * scale,
          width: w * scale,
          height: h * scale,
        }}
      />
    </View>
  )
}
