import { type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import {
  Bell,
  GalleryHorizontalEnd,
  Gamepad2,
  House,
  type IconNode,
  Power,
  Wifi,
  WifiOff,
} from 'lucide'
import { type RefObject, useRef } from 'react'
import { useProfile } from '@/lib/use-profile'
import { cn } from '@/lib/utils'
import { Avatar } from './avatar'
import { Key } from './controls'

/** From left to right, in the order the console has them. */
export type DockId = 'home' | 'recent' | 'messages' | 'online' | 'controller' | 'profile' | 'power'

export interface DockItem {
  id: DockId
  /** Shown above it while it has the focus. */
  label: string
  /** For what is switched on or off elsewhere. */
  off?: boolean
  onPress: () => void
}

const ICONS: Record<Exclude<DockId, 'profile'>, IconNode> = {
  home: House,
  recent: GalleryHorizontalEnd,
  messages: Bell,
  online: Wifi,
  controller: Gamepad2,
  power: Power,
}

/**
 * The row of round buttons at the bottom, where the console draws its Control Centre over any
 * app when the PS button is pressed. An app cannot open that one or put anything in it, so this
 * has only what can be done here.
 */
export function Dock({
  items,
  first,
  messages,
  up,
  shown,
  hint,
  onFocus,
}: {
  items: DockItem[]
  first: RefObject<NativeHandle | null>
  messages: RefObject<NativeHandle | null>
  /** Where Up leads from here. Down leads nowhere, for whoever holds it on the way here. */
  up: RefObject<NativeHandle | null>
  shown: boolean
  /** Says which button leads here. */
  hint: boolean
  onFocus: () => void
}) {
  const profile = useProfile()
  const last = useRef<NativeHandle | null>(null)
  return (
    <View testID="dock" className={cn('flex-row items-center gap-2', !shown && 'opacity-0')}>
      <View className={cn('absolute left-[-60px]', !hint && 'opacity-0')}>
        <Key button="circle" />
      </View>
      {items.map(({ id, label, off, onPress }, i) => {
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
            className="h-[52px] w-[52px] items-center justify-center rounded-full transition-all duration-150 focus:bg-ps-selection focus:ring-[3px] focus:ring-ps-accent-strong focus:ring-offset-4"
          >
            {({ focused }) => (
              <>
                {id === 'profile' ? (
                  <Avatar profile={profile} size={36} />
                ) : (
                  <UiIcon
                    icon={off && id === 'online' ? WifiOff : ICONS[id]}
                    size={28}
                    color={focused ? colors.onSelection : off ? '#ffffff80' : colors.text}
                  />
                )}
                {focused ? (
                  <View className="absolute bottom-[68px] left-[-174px] w-[400px] items-center">
                    {/* Dark, to be read on the case behind it. */}
                    <View className="rounded-lg bg-black/75 px-4 py-2">
                      <Text numberOfLines={1} className="text-base text-white">
                        {label}
                      </Text>
                    </View>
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
