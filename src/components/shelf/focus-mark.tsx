import { View } from '@prosperokit/react'

/** A second cue beside size and brightness. Leave the edges of the artwork alone. */
export function FocusMark({ center, top, width }: { center: number; top: number; width: number }) {
  return (
    <View
      testID="cover-focus"
      className="absolute h-[12px] rounded-full bg-black/85 p-[2px]"
      style={{ top, width, left: Math.round(center - width / 2) }}
    >
      <View className="flex-1 rounded-full" style={{ backgroundColor: '#73e4ff' }} />
    </View>
  )
}
