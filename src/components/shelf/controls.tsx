import { Text, useAppInfo, View } from '@prosperokit/react'
import { type HintItem, UiIcon } from '@prosperokit/ui/primitives'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Circle,
  type IconNode,
  Menu,
  Square,
  Triangle,
  X,
} from 'lucide'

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

const ICONS: Partial<Record<HintItem['button'], IconNode>> = {
  cross: X,
  circle: Circle,
  square: Square,
  triangle: Triangle,
  options: Menu,
  up: ArrowUp,
  down: ArrowDown,
  left: ArrowLeft,
  right: ArrowRight,
}

/**
 * One button: a ring with its sign, or the key that stands for it on a computer. `bare`: only
 * what is written on it, for the shoulder buttons.
 */
export function Key({
  button,
  ink = '#ffffff',
  bare,
}: {
  button: HintItem['button']
  ink?: string
  bare?: boolean
}) {
  const console = useAppInfo().platform === 'ps5'
  const icon = ICONS[button]
  if (console && icon) {
    return (
      <View
        className="h-[36px] w-[36px] items-center justify-center rounded-full border-2"
        style={{ borderColor: `${ink}80` }}
      >
        <UiIcon icon={icon} size={18} color={ink} />
      </View>
    )
  }
  if (console && button === 'touchpad') {
    return <View className="h-[28px] w-[44px] rounded-lg border-2 border-white/50" />
  }
  const name = console ? button.toUpperCase() : (keys[button] ?? button)
  if (bare) return <Text className="text-[20px] font-semibold text-white/80">{name}</Text>
  return (
    <View
      className="h-[36px] min-w-[44px] items-center justify-center rounded-md border-2 px-2"
      style={{ borderColor: `${ink}80` }}
    >
      <Text className="text-[20px] font-semibold" style={{ color: ink }}>
        {name}
      </Text>
    </View>
  )
}

/** What a button does, beside it. */
export function Hint({
  button,
  label,
  ink = '#ffffff',
}: {
  button: HintItem['button']
  label: string
  ink?: string
}) {
  return (
    <View className="flex-row items-center gap-3">
      <Key button={button} ink={ink} />
      <Text className="text-[26px] font-semibold" style={{ color: ink }}>
        {label}
      </Text>
    </View>
  )
}

export function Controls({ items }: { items: HintItem[] }) {
  return (
    <View className="flex-row items-center gap-8">
      {items.map(({ button, label }) => (
        <Hint key={button} button={button} label={label} />
      ))}
    </View>
  )
}
