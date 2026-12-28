import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import type { RefObject } from 'react'
import { cn } from '@/lib/utils'
import { BASIC, Controls } from './controls'
import { PANEL, PANEL_TITLE } from './game-panel'
import { type Layout, layouts, viewLines } from './layout'

/** How a tab shows its games. The one in focus is what the tab beside it looks like already. */
export function ViewPanel({
  anchor,
  name,
  view,
  onTry,
  onUse,
  onEvery,
  close,
}: {
  anchor: RefObject<NativeHandle | null>
  /** Of the tab. */
  name: string
  view: Layout
  onTry: (view: Layout) => void
  onUse: (view: Layout) => void
  /** The view that is shown now becomes that of all tabs. */
  onEvery: () => void
  close: () => void
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  return (
    <Overlay dim={false} align="none" onBack={close} testID="view-panel">
      <FocusScope {...focus} className={PANEL}>
        <View className="gap-1 px-5">
          <Text className={PANEL_TITLE}>View</Text>
          <Text numberOfLines={1} className="text-[24px] text-white/80">
            {`How the tab ${name} shows its games`}
          </Text>
        </View>
        <View className="flex-1">
          {layouts.map((id) => (
            <Pressable
              key={id}
              testID={`view-${id}`}
              autoFocus={id === view}
              onFocus={() => onTry(id)}
              onPress={() => onUse(id)}
              className="h-[88px] justify-center rounded-xl px-5 focus:bg-ps-selection"
            >
              {({ focused }) => (
                <>
                  <Text
                    className={cn(
                      'text-[29px] font-semibold',
                      focused ? 'text-ps-on-selection' : 'text-white',
                    )}
                  >
                    {id}
                  </Text>
                  <Text
                    className={cn(
                      'text-[22px]',
                      focused ? 'text-ps-on-selection' : 'text-white/80',
                    )}
                  >
                    {viewLines[id]}
                  </Text>
                </>
              )}
            </Pressable>
          ))}
          <Pressable
            testID="view-every"
            onPress={onEvery}
            className="mt-6 h-[72px] flex-row items-center justify-between rounded-xl px-5 focus:bg-ps-selection"
          >
            {({ focused }) => (
              <>
                <Text
                  className={cn(
                    'text-[29px] font-semibold',
                    focused ? 'text-ps-on-selection' : 'text-white',
                  )}
                >
                  Use for every tab
                </Text>
                <Text
                  className={cn('text-[26px]', focused ? 'text-ps-on-selection' : 'text-white/80')}
                >
                  {view}
                </Text>
              </>
            )}
          </Pressable>
        </View>
        <View className="px-5">
          <Controls items={BASIC} />
        </View>
      </FocusScope>
    </Overlay>
  )
}
