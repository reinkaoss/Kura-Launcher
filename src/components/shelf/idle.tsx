import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { Game } from '@/lib/games'
import { Artwork } from './details'
import { Movie } from './movie'

export function useInactivity(seconds: number, enter: () => void) {
  const trigger = useRef(enter)
  trigger.current = enter
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const reset = useCallback(() => {
    clearTimeout(timer.current)
    if (seconds > 0) timer.current = setTimeout(() => trigger.current(), seconds * 1000)
  }, [seconds])
  useEffect(() => {
    reset()
    return () => clearTimeout(timer.current)
  }, [reset])
  return reset
}

export function Idle({
  movie = 0,
  game,
  anchor,
  close,
  clock,
  reduced,
}: {
  movie?: number
  game: Game
  anchor: RefObject<NativeHandle | null>
  close: () => void
  clock: boolean
  reduced: boolean
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const now = useClock()
  const [visible, setVisible] = useState(reduced)
  useEffect(() => {
    if (reduced) return
    const timer = setTimeout(() => setVisible(true), 30)
    return () => clearTimeout(timer)
  }, [reduced])
  return (
    <Overlay align="none" onBack={close} dim={false}>
      <FocusScope {...focus} className="absolute bottom-0 left-0 right-0 top-0">
        <Pressable
          autoFocus
          className={
            reduced
              ? 'flex-1'
              : visible
                ? 'flex-1 opacity-100 transition-all duration-200'
                : 'flex-1 opacity-0 transition-all duration-200'
          }
          onPress={close}
          onKey={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (
              e.nativeEvent.phase === 'down' &&
              e.nativeEvent.button !== 'cross' &&
              e.nativeEvent.button !== 'circle'
            )
              close()
          }}
        >
          <Artwork game={game} />
          <Movie opacity={movie} />
          {clock ? (
            <View
              className="absolute left-0 right-0 top-0 h-[220px] items-end px-[96px] pt-[48px]"
              style={{
                backgroundGradient: {
                  angle: 180,
                  stops: [
                    { offset: 0, color: '#00000099' },
                    { offset: 1, color: '#00000000' },
                  ],
                },
              }}
            >
              <Text className="text-4xl font-light text-white">{formatClock(now)}</Text>
            </View>
          ) : null}
        </Pressable>
      </FocusScope>
    </Overlay>
  )
}
