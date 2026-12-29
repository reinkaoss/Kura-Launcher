import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { Game } from '@/lib/games'
import { spotlight } from '@/lib/spotlight'
import { isTile } from '@/lib/systems'
import { useAllStats } from '@/lib/use-stats'
import { cn } from '@/lib/utils'
import { Hint } from './controls'
import { Artwork, Shade } from './details'
import { fade, PlayPill } from './game-info'
import { Lines } from './lines'
import { Logo } from './logo'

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

/** How long each game is shown, and the buttons after one was pressed. */
const PAGE_MS = 12_000
const BUTTONS_MS = 15_000
const TICK_MS = 250
const ROOM = { width: 480, height: 150 }

/** The picture of a game, which comes in over the one before. */
function Picture({ game, reduced }: { game: Game; reduced: boolean }) {
  const [visible, setVisible] = useState(reduced)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 30)
    return () => clearTimeout(timer)
  }, [])
  return (
    <View
      className={cn(
        'absolute bottom-0 left-0 right-0 top-0',
        !reduced && 'transition-opacity duration-700',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <Artwork game={game} />
    </View>
  )
}

/** How long it is until the next game. */
function Countdown() {
  const [ticks, setTicks] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTicks((n) => n + 1), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  const width = 120
  return (
    <View className="h-[6px] overflow-hidden rounded-full bg-white/25" style={{ width }}>
      <View
        className="h-[6px] rounded-full bg-white"
        style={{ width: Math.min(width, Math.round((ticks * TICK_MS * width) / PAGE_MS)) }}
      />
    </View>
  )
}

/** Cinema mode: the pictures of your games on the whole screen, one after the other. */
export function Idle({
  game: first,
  games,
  anchor,
  close,
  clock,
  reduced,
  canPlay,
  play,
  details,
}: {
  /** The one that it begins with. */
  game: Game
  games: Game[]
  anchor: RefObject<NativeHandle | null>
  close: () => void
  clock: boolean
  reduced: boolean
  canPlay: (game: Game) => boolean
  play: (game: Game) => void
  details: (game: Game) => void
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const now = useClock()
  const statsOf = useAllStats()
  // Made once: the list may change behind it, and must not begin anew.
  const [pages] = useState(() => spotlight(first, games, statsOf, Date.now()))
  /** `before`: the one whose picture stays below until the next has come in. */
  const [{ at, before }, setPlace] = useState<{ at: number; before?: number }>({ at: 0 })
  /** Counts what was pressed, and is 0 while the buttons are away. */
  const [presses, setPresses] = useState(0)
  const page = pages[at]
  const go = useCallback(
    (by: number) =>
      setPlace(({ at }) => ({ at: (at + by + pages.length) % pages.length, before: at })),
    [pages],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` starts the wait again
  useEffect(() => {
    if (pages.length < 2) return
    const timer = setTimeout(() => go(1), PAGE_MS)
    return () => clearTimeout(timer)
  }, [at, pages, go])
  useEffect(() => {
    if (!presses) return
    const timer = setTimeout(() => setPresses(0), BUTTONS_MS)
    return () => clearTimeout(timer)
  }, [presses])
  const game = page?.game ?? first
  const below = before === undefined ? undefined : pages[before]?.game
  const shown = presses > 0
  const title = (
    <Lines width={820} size={60} bold className="text-white">
      {game.title}
    </Lines>
  )
  return (
    <Overlay align="none" onBack={close} dim={false} testID="cinema">
      <FocusScope {...focus} className="absolute bottom-0 left-0 right-0 top-0">
        <Pressable
          testID="cinema-page"
          autoFocus
          className="flex-1"
          // The first press only brings the buttons, or it would start a game nobody asked for.
          onPress={() => {
            if (shown && canPlay(game)) play(game)
            else setPresses((n) => n + 1)
          }}
          onKey={(e) => {
            const { button, phase } = e.nativeEvent
            if (button === 'cross' || button === 'circle') return
            e.preventDefault()
            e.stopPropagation()
            if (phase !== 'down') return
            if (button === 'square' || button === 'down') return details(game)
            setPresses((n) => n + 1)
            if (pages.length > 1 && (button === 'left' || button === 'right'))
              go(button === 'left' ? -1 : 1)
          }}
        >
          {below ? <Picture key={`${below.id} below`} game={below} reduced /> : null}
          <Picture key={game.id} game={game} reduced={reduced} />
          <Shade
            angle={180}
            stops={[
              [0, '#050810b3'],
              [0.2, '#05081000'],
              [0.55, '#05081000'],
              [1, '#050810f2'],
            ]}
          />
          {clock ? (
            <Text className="absolute right-[96px] top-[62px] text-[27px] font-semibold text-white">
              {formatClock(now)}
            </Text>
          ) : null}
          <View
            className={cn(
              'absolute bottom-[72px] left-[96px]',
              !reduced && 'transition-all duration-300',
            )}
            style={{ transform: [{ translateY: shown ? -122 : 0 }] }}
          >
            {game.logo ? (
              <Logo key={game.logo} source={game.logo} room={ROOM}>
                {title}
              </Logo>
            ) : (
              title
            )}
            <Text testID="reason" className="mt-[26px] text-[44px] font-bold text-white">
              {page?.title}
            </Text>
            {page?.text ? (
              <View className="mt-[6px]">
                <Lines width={1100} size={27} className="font-medium text-white/85">
                  {page.text}
                </Lines>
              </View>
            ) : null}
          </View>
          <View
            testID="cinema-buttons"
            className={cn(
              'absolute bottom-[72px] left-[96px] right-[96px] h-[66px] flex-row items-center gap-[48px]',
              fade(shown, reduced),
            )}
          >
            {canPlay(game) ? <PlayPill>{isTile(game.system) ? 'Open' : 'Play'}</PlayPill> : null}
            <Hint button="square" label="Details" />
            <Hint button="circle" label="Back" />
            {pages.length > 1 ? (
              <View className="ml-auto flex-row items-center gap-[20px]">
                <Hint button="right" label="Next" />
                <Countdown key={game.id} />
              </View>
            ) : null}
          </View>
        </Pressable>
      </FocusScope>
    </Overlay>
  )
}
