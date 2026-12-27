import { Text, useAppInfo, View } from '@prosperokit/react'
import { ButtonGlyph, type HintItem, UiIcon } from '@prosperokit/ui/primitives'
import { Menu } from 'lucide'

const keys: Partial<Record<HintItem['button'], string>> = {
  square: 'Space',
  triangle: 'Tab',
  cross: 'Enter',
  circle: 'Esc',
  options: 'F1',
  l1: 'Q',
  r1: 'E',
  up: '↑',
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

/** Buttons that are told apart by what is written on them. The pictures of them are too small. */
const LETTERS: HintItem['button'][] = ['l1', 'r1', 'l2', 'r2']

/** One button: as it looks on the controller, or the key that stands for it on a computer. */
export function Key({ button }: { button: HintItem['button'] }) {
  const { platform } = useAppInfo()
  const console = platform === 'ps5'
  if (console && button !== 'options' && !LETTERS.includes(button)) {
    return <ButtonGlyph button={button} size={36} />
  }
  return (
    <View className="h-[40px] min-w-[48px] items-center justify-center rounded-md border border-white/50 bg-white/10 px-2">
      {console && button === 'options' ? (
        <UiIcon icon={Menu} size={22} color="#ffffff" />
      ) : (
        <Text className="text-[22px] font-semibold text-white">
          {console ? button.toUpperCase() : (keys[button] ?? button)}
        </Text>
      )}
    </View>
  )
}

export function Controls({ items }: { items: HintItem[] }) {
  return (
    <View className="flex-row items-center gap-6">
      {items.map(({ button, label }) => (
        <View key={button} className="flex-row items-center gap-2">
          <Key button={button} />
          <Text className="text-[26px] text-white">{label}</Text>
        </View>
      ))}
    </View>
  )
}
