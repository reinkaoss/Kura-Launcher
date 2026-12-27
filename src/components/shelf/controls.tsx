import { Text, useAppInfo, View } from '@prosperokit/react'
import { Hint, type HintItem } from '@prosperokit/ui/primitives'

const keys: Partial<Record<HintItem['button'], string>> = {
  square: 'Space',
  triangle: 'Tab',
  cross: 'Enter',
  circle: 'Esc',
  options: 'F1',
  l1: 'Q',
  r1: 'E',
  down: '↓',
  left: '←',
  right: '→',
  l2: 'Z',
  r2: 'C',
  touchpad: 'F2',
}

/** For a page where nothing else can be pressed. */
export const BASIC: HintItem[] = [
  { button: 'cross', label: 'Select' },
  { button: 'circle', label: 'Back' },
]

/** Match the desktop host's keyboard bindings while keeping console glyphs on PS5. */
export function Controls({ items }: { items: HintItem[] }) {
  const { platform } = useAppInfo()
  if (platform === 'ps5') return <Hint items={items} />
  return (
    <View className="flex-row items-center gap-7">
      {items.map(({ button, label }) => (
        <View key={button} className="flex-row items-center gap-3">
          <View className="min-w-[36px] items-center rounded-md border border-white/60 px-2 py-1">
            <Text className="text-xs text-white">{keys[button] ?? button}</Text>
          </View>
          <Text className="text-xs text-white/80">{label}</Text>
        </View>
      ))}
    </View>
  )
}
