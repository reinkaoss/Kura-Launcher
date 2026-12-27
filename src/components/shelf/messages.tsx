import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { formatClock } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useEffect } from 'react'
import { dismissToast, ToastCard, useMessages } from '@/components/ui/toast'
import { Controls } from './controls'
import { PANEL } from './game-panel'

/** What this app has said since it was opened, for whoever was too slow to read it. */
export function Messages({
  anchor,
  close,
}: {
  anchor: RefObject<NativeHandle | null>
  close: () => void
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const messages = useMessages()
  // One that is still on the screen would be there twice.
  useEffect(() => {
    for (const { id } of messages) dismissToast(id)
  }, [messages])
  return (
    <Overlay dim={false} align="none" onBack={close} testID="messages">
      <FocusScope {...focus} className={PANEL}>
        <Text className="px-5 font-light text-ps-text" style={{ fontSize: 40, lineHeight: 54 }}>
          Messages
        </Text>
        <Pressable autoFocus onPress={close} className="flex-1 gap-4 overflow-hidden px-5">
          {messages.map(({ at, ...item }) => (
            <View key={item.id} className="gap-1">
              <Text className="text-sm text-white/70">{formatClock(at)}</Text>
              <ToastCard item={item} />
            </View>
          ))}
          {messages.length ? null : (
            <Text className="text-base text-white/80">Nothing since you opened this app.</Text>
          )}
        </Pressable>
        <View className="flex-row justify-end px-5">
          <Controls items={[{ button: 'circle', label: 'Back' }]} />
        </View>
      </FocusScope>
    </Overlay>
  )
}
