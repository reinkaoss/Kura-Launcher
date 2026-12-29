import { Icon, Text, useAppInfo, View } from '@prosperokit/react'
import type { HintItem } from '@prosperokit/ui/primitives'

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

/** The sign on each button, drawn in lines on a field of 38 by 38. */
const SIGNS: Partial<Record<HintItem['button'], string>> = {
  cross: 'M13.5 13.5 L24.5 24.5 M24.5 13.5 L13.5 24.5',
  circle: 'M12 19 A7 7 0 1 0 26 19 A7 7 0 1 0 12 19 Z',
  square: 'M12.5 12.5 H25.5 V25.5 H12.5 Z',
  triangle: 'M19 11.5 L26.5 24.5 H11.5 Z',
  options: 'M12.5 14 H25.5 M12.5 19 H25.5 M12.5 24 H25.5',
  touchpad:
    'M11 13.5 H27 A1.6 1.6 0 0 1 28.6 15.35 L27.4 22.8 A2 2 0 0 1 25.4 24.5 H12.6 A2 2 0 0 1 10.6 22.8 L9.4 15.35 A1.6 1.6 0 0 1 11 13.5 Z',
  up: 'M19 26.5 V12 M13 18 L19 12 L25 18',
  down: 'M19 11.5 V26 M13 20 L19 26 L25 20',
  left: 'M26.5 19 H12 M18 13 L12 19 L18 25',
  right: 'M11.5 19 H26 M20 13 L26 19 L20 25',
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
  const sign = SIGNS[button]
  if (console && sign) {
    return (
      <View
        className="h-[36px] w-[36px] items-center justify-center rounded-full border-2"
        style={{ borderColor: `${ink}80` }}
      >
        <Icon
          size={38}
          color={ink}
          icon={{
            viewBox: [38, 38],
            paths: [
              {
                d: sign,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2.6,
                lineCap: 'round',
                lineJoin: 'round',
              },
            ],
          }}
        />
      </View>
    )
  }
  const name = console ? button.toUpperCase() : (keys[button] ?? button)
  if (bare) return <Text className="text-[21px] font-semibold text-white/70">{name}</Text>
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
export function Hint({ button, label }: { button: HintItem['button']; label: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <Key button={button} ink="#ffffff" />
      <Text className="text-[24px] font-medium text-white/90">{label}</Text>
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
