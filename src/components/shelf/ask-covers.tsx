import { FocusScope, type NativeHandle, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

/** It comes up by itself: what was pressed just then was meant for the shelf. */
export const UNASKED_MS = 800

/**
 * Asked once, with the first list of games. Titles go to other sites when this is on, so
 * nothing is looked up before someone has said yes.
 */
export function AskCovers({
  anchor,
  preview,
  answer,
}: {
  anchor: RefObject<NativeHandle | null>
  /** The preview on a computer asks the PlayStation Store too. */
  preview: boolean
  answer: (yes: boolean) => void
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const heard = useRef(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      heard.current = true
    }, UNASKED_MS)
    return () => clearTimeout(timer)
  }, [])
  const say = (yes: boolean) => {
    if (heard.current) answer(yes)
  }
  return (
    <Overlay testID="ask-covers" onBack={() => say(false)}>
      <FocusScope {...focus} className="w-[980px] gap-6 rounded-[28px] bg-[#16181d] p-12">
        <Text className="text-[40px] font-semibold text-white">Look for covers online?</Text>
        <Text className="text-[26px] leading-[38px] text-white/90">
          This app can find box art, backgrounds, logos and descriptions for your games by itself.
        </Text>
        <Text className="text-[26px] leading-[38px] text-white/90">
          {`To search for them it sends the titles of your games to sites such as Steam, Nintendo and Wikipedia. ${
            preview
              ? 'This preview also asks the PlayStation Store.'
              : 'PlayStation is never contacted.'
          }`}
        </Text>
        <Text className="text-[22px] text-white/70">
          You are only asked once. You can change it in Settings at any time.
        </Text>
        <View className="flex-row gap-6 pt-4">
          {/* Both alike, so that only the one in focus is white. */}
          <Button
            autoFocus
            size="lg"
            variant="secondary"
            testID="ask-covers-yes"
            onPress={() => say(true)}
          >
            Look for covers
          </Button>
          <Button size="lg" variant="secondary" testID="ask-covers-no" onPress={() => say(false)}>
            Not now
          </Button>
        </View>
      </FocusScope>
    </Overlay>
  )
}
