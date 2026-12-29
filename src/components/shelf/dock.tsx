import { type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import {
  Bell,
  Clapperboard,
  GalleryHorizontalEnd,
  Gamepad2,
  House,
  type IconNode,
  Power,
  Settings,
  SquarePen,
  Wifi,
  WifiOff,
} from 'lucide'
import { type RefObject, useRef } from 'react'
import { useProfile } from '@/lib/use-profile'
import { Avatar } from './avatar'
import { fade } from './game-info'

export const lens: IconNode = [
  ['circle', { cx: '10', cy: '10', r: '7.25' }],
  ['path', { d: 'M15.2 15.2 21.5 21.5' }],
]

const ICONS = {
  home: House,
  recent: GalleryHorizontalEnd,
  search: lens,
  messages: Bell,
  cinema: Clapperboard,
  tabs: SquarePen,
  online: Wifi,
  controller: Gamepad2,
  settings: Settings,
  power: Power,
}

export type DockId = keyof typeof ICONS | 'profile'

export interface DockItem {
  id: DockId
  /** Shown below it while it has the focus. */
  label: string
  /** For what is switched on or off elsewhere. */
  off?: boolean
  /** Something new is behind it. */
  dot?: boolean
  onPress: () => void
}

/**
 * The menu: a row of round buttons at the bottom, where the console draws its Control Centre
 * over any app when the PS button is pressed. An app cannot open that one or put anything in
 * it, so this has only what can be done here.
 */
export function Dock({
  items,
  first,
  messages,
  up,
  shown,
  reduced,
  onFocus,
}: {
  items: DockItem[]
  first: RefObject<NativeHandle | null>
  messages: RefObject<NativeHandle | null>
  /** Where Up leads from here. Down leads nowhere, for whoever holds it on the way here. */
  up: RefObject<NativeHandle | null>
  shown: boolean
  reduced: boolean
  onFocus: () => void
}) {
  const profile = useProfile()
  const last = useRef<NativeHandle | null>(null)
  return (
    <View
      testID="dock"
      // Below the last row of covers, and with room for the name of the button.
      className={`absolute left-0 right-0 top-[916px] flex-row items-center justify-center gap-[20px] ${fade(shown, reduced)}`}
    >
      {items.map(({ id, label, off, dot, onPress }, i) => {
        const own = i === 0 ? first : i === items.length - 1 ? last : undefined
        return (
          <Pressable
            key={id}
            ref={id === 'messages' ? messages : own}
            testID={`dock-${id}`}
            nextFocusUp={up}
            nextFocusLeft={i === 0 ? first : undefined}
            nextFocusRight={i === items.length - 1 ? last : undefined}
            onFocus={onFocus}
            onPress={onPress}
            className="h-[84px] w-[84px] items-center justify-center rounded-full bg-white/15 transition-all duration-150 focus:scale-[1.12] focus:bg-ps-selection"
          >
            {({ focused }) => (
              <>
                {id === 'profile' ? (
                  <Avatar profile={profile} size={58} />
                ) : (
                  <UiIcon
                    icon={off && id === 'online' ? WifiOff : ICONS[id]}
                    size={32}
                    color={focused ? colors.onSelection : off ? '#ffffff80' : colors.text}
                  />
                )}
                {dot ? (
                  <View className="absolute right-[5px] top-[3px] h-[20px] w-[20px] rounded-full border-[3px] border-[#0a0b0e] bg-[#ff5a5f]" />
                ) : null}
                {focused ? (
                  <View className="absolute left-[-158px] top-[90px] w-[400px] items-center">
                    <Text numberOfLines={1} className="text-[22px] font-semibold text-white">
                      {label}
                    </Text>
                  </View>
                ) : null}
              </>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}
