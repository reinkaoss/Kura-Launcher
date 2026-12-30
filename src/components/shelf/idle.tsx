import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react'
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
const BUTTONS_MS = 10_000
const ROOM = { width: 480, height: 150 }

/** Comes in over what was there before. */
function Fade({
  reduced,
  quick,
  children,
}: {
  reduced: boolean
  quick?: boolean
  children: ReactNode
}) {
  const [visible, setVisible] = useState(reduced)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 30)
    return () => clearTimeout(timer)
  }, [])
  return (
    <View
      className={cn(
        'absolute bottom-0 left-0 right-0 top-0',
        !reduced && (quick ? 'transition-opacity duration-300' : 'transition-opacity duration-700'),
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      {children}
    </View>
  )
}

/** The picture of a game, which comes in over the one before. */
function Picture({ game, reduced }: { game: Game; reduced: boolean }) {
  return (
    <Fade reduced={reduced}>
      <Artwork game={game} />
    </Fade>
  )
}

/** Over everything while a game starts, until this app is gone. */
export function Starting({
  game,
  atOnce,
}: {
  game: Game
  /** Not over the shelf, but in place of a page that had the same picture. */
  atOnce: boolean
}) {
  const title = (
    <Lines width={820} size={60} bold className="text-white">
      {game.title}
    </Lines>
  )
  return (
    <View testID="starting" className="absolute bottom-0 left-0 right-0 top-0">
      <Fade reduced={atOnce} quick>
        <Artwork game={game} />
        <Shade
          angle={180}
          stops={[
            [0, '#05081000'],
            [0.45, '#05081000'],
            [1, '#050810f2'],
          ]}
        />
        <View className="absolute bottom-[72px] left-[96px] right-[96px]">
          {game.logo ? (
            <Logo key={game.logo} source={game.logo} room={ROOM}>
              {title}
            </Logo>
          ) : (
            title
          )}
          <Text className="mt-[26px] text-[27px] font-medium text-white/85">Starting…</Text>
        </View>
      </Fade>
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
  onShow,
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
  /** Which one is on the screen, and nothing once it closes. */
  onShow: (id: string | undefined) => void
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
  const shown = presses > 0
  // While the buttons are there it waits, or Cross could start a game that has only just come.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` starts the wait again
  useEffect(() => {
    if (shown || pages.length < 2) return
    const timer = setTimeout(() => go(1), PAGE_MS)
    return () => clearTimeout(timer)
  }, [at, pages, go, shown])
  useEffect(() => {
    if (!presses) return
    const timer = setTimeout(() => setPresses(0), BUTTONS_MS)
    return () => clearTimeout(timer)
  }, [presses])
  // As it is now: its picture may have been found since, or the game deleted.
  const id = page?.game.id
  const known = games.find((g) => g.id === id)
  const game = known ?? page?.game ?? first
  const playable = known !== undefined && canPlay(known)
  useEffect(() => {
    onShow(id)
    return () => onShow(undefined)
  }, [id, onShow])
  /** The button that is held: the engine sends it again and again. */
  const held = useRef<string>(undefined)
  const below = before === undefined ? undefined : pages[before]?.game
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
          // The first press only brings the buttons, or it would do something nobody asked for.
          onPress={() => {
            if (shown && playable) play(game)
            else setPresses((n) => n + 1)
          }}
          onKey={(e) => {
            const { button, phase } = e.nativeEvent
            if (button === 'cross' || button === 'circle') return
            e.preventDefault()
            e.stopPropagation()
            const again = held.current === button
            held.current = phase === 'down' ? button : undefined
            if (phase !== 'down' || again) return
            if (!shown) return setPresses(1)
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
              [0.45, '#05081000'],
              [1, '#050810f2'],
            ]}
          />
          {/* Behind the text, which is on the left: some pictures are white there. */}
          <Shade
            angle={90}
            stops={[
              [0, '#050810cc'],
              [0.3, '#05081099'],
              [0.65, '#05081000'],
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
            {playable ? <PlayPill>{isTile(game.system) ? 'Open' : 'Play'}</PlayPill> : null}
            <Hint button="square" label="Details" />
            <Hint button="circle" label="Back" />
            {pages.length > 1 ? (
              <View className="ml-auto flex-row items-center gap-[20px]">
                <Text className="text-[24px] font-medium text-white/85">
                  {at + 1} of {pages.length}
                </Text>
                <Hint button="right" label="Next" />
              </View>
            ) : null}
          </View>
        </Pressable>
      </FocusScope>
    </Overlay>
  )
}
