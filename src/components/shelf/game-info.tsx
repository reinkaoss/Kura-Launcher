import { Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { isTile } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { useStats } from '@/lib/use-stats'
import { cn } from '@/lib/utils'
import { Hint, Key } from './controls'
import { Facts } from './facts'
import type { CaseView } from './layout'
import { BOLD, Lines } from './lines'
import { Logo } from './logo'
import { OrbitInfo } from './orbit'

/** Where the focus is on the home screen: the games, or the row of buttons that Circle opens. */
export type Area = 'cases' | 'dock'

/** From the edge of the screen, and what a panel at the right leaves of it. */
const MARGIN = 96
const WIDE = 1920 - 2 * MARGIN
const BESIDE_PANEL = 1200 - 2 * (MARGIN / 2)
/**
 * Where the text begins, and how wide it may be. On the bookshelf the buttons are at the right
 * of it. Beside a case with its disc it stands over the picture of the game, with more room for
 * a logo, and the buttons below it.
 */
const PLACES = {
  Showcase: { left: MARGIN, top: 776, width: WIDE },
  Bookshelf: { left: MARGIN, top: 860, width: 1060 },
  Disc: { left: 770, top: 186, width: 700 },
  Grid: { left: MARGIN, top: 896, width: 1060 },
}
/** The text beside a disc ends here, right above the buttons, however much of it there is. */
const DISC_HEIGHT = 430
const BIG_LOGO = { width: 520, height: 176 }
/** As high as the room for a title. */
const LOGO = { width: 480, height: 72 }

/** Fades in, and is gone at once. */
export const fade = (shown: boolean, reduced: boolean) =>
  cn(!shown && 'opacity-0', shown && !reduced && 'transition-all duration-200')

/** The game in focus, below or beside its case: what it is called, and what is known about it. */
export function GameInfo({
  game,
  view,
  shown,
  aside,
  reduced,
  logo,
  showStats,
  description,
  notes,
}: {
  game: Game
  /** `Grid` stands for all that show many games at a time. */
  view: CaseView | 'Orbit' | 'Grid'
  /** Not while the next case is on its way. */
  shown: boolean
  /** A panel covers the right of the screen, and the cases have moved over for it. */
  aside: boolean
  reduced: boolean
  /** Its logo stands in the place of its title. Beside a disc and in Orbit it always does. */
  logo: boolean
  showStats: boolean
  description: boolean
  /** What else there is to say, such as that you are playing it. */
  notes: string[]
}) {
  // Nothing is asked of the console that is not shown.
  const { stats } = useStats(showStats ? game : undefined)
  if (view === 'Orbit')
    return (
      <OrbitInfo
        shown={shown}
        reduced={reduced}
        game={game}
        description={description}
        stats={showStats && !isTile(game.system) ? stats : undefined}
        notes={notes}
      />
    )
  const middle = view === 'Showcase'
  const beside = view === 'Disc'
  const place = PLACES[view]
  const width = aside && !beside ? BESIDE_PANEL : place.width
  const grid = view === 'Grid'
  const most = grid ? 44 : middle ? 48 : 56
  const size = Math.max(34, Math.min(most, Math.floor(width / textWidth(game.title, BOLD))))
  const title = beside ? (
    <View testID="title">
      <Lines width={width} size={60} most={2} bold className="text-white">
        {game.title}
      </Lines>
    </View>
  ) : (
    <Text
      testID="title"
      numberOfLines={1}
      className="font-bold text-white"
      style={{ fontSize: size, lineHeight: 72, maxWidth: width }}
    >
      {game.title}
    </Text>
  )
  return (
    <View
      testID="info"
      className={cn(
        'absolute',
        middle && 'items-center',
        beside && 'justify-end',
        fade(shown, reduced),
      )}
      style={{
        width,
        left: middle && aside ? MARGIN / 2 : place.left,
        top: place.top,
        ...(beside && { height: DISC_HEIGHT }),
      }}
    >
      <View
        testID="title-slot"
        className={beside ? 'mb-[26px]' : 'mb-[14px] h-[72px] justify-center'}
      >
        {(logo || beside) && game.logo ? (
          <Logo key={game.logo} source={game.logo} room={beside ? BIG_LOGO : LOGO}>
            {title}
          </Logo>
        ) : (
          title
        )}
      </View>
      <Facts game={game} stats={showStats ? stats : undefined} notes={notes} />
      {middle || grid || !description || !game.about ? null : beside ? (
        <View testID="about" className="mt-[12px]">
          <Lines width={width} size={25} most={3} className="font-medium text-white/85">
            {game.about}
          </Lines>
        </View>
      ) : (
        <Text
          testID="about"
          numberOfLines={1}
          className="mt-[12px] text-[25px] font-medium text-white/85"
          style={{ width }}
        >
          {game.about}
        </Text>
      )}
    </View>
  )
}

const TOPS = { orbit: 948, middle: 942, under: 648, right: 958, low: 946 }

/** What the buttons do to the game in focus. Each has one of its own, so none takes the focus. */
export function Actions({
  shown,
  reduced,
  place,
  hints,
  play,
  missing,
  busy,
}: {
  shown: boolean
  reduced: boolean
  /**
   * Below the text, in the middle or where it begins; at the right beside it; or at the end of
   * a page of covers.
   */
  place: 'middle' | 'under' | 'right' | 'low' | 'orbit'
  hints: boolean
  /** What Cross does to it, if anything. */
  play?: string
  /** It is not on this console. */
  missing: boolean
  /** Said in its place while the game is being started. */
  busy?: string
}) {
  const orbit = place === 'orbit'
  const says = busy ?? play
  const under = place === 'under'
  const page = hints && !busy ? <Hint button="square" label="Details" /> : null
  return (
    <View
      testID="actions"
      className={cn(
        'absolute h-[66px] flex-row items-center',
        place === 'middle' || orbit ? 'gap-[48px]' : 'gap-[38px]',
        orbit
          ? 'left-[96px]'
          : place === 'middle'
            ? 'left-0 right-0 justify-center'
            : !under && 'right-[96px]',
        fade(shown, reduced),
      )}
      style={{ top: TOPS[place], ...(under && { left: PLACES.Disc.left }) }}
    >
      {under || orbit ? null : page}
      {says ? (
        <PlayPill busy={busy !== undefined} outlined={orbit}>
          {says}
        </PlayPill>
      ) : missing ? (
        <View className="h-[66px] items-center justify-center rounded-full border-2 border-white/40 px-8">
          <Text className="text-[26px] font-semibold text-white/80">Not installed</Text>
        </View>
      ) : null}
      {under || orbit ? page : null}
      {hints && !busy ? <Hint button="options" label="Options" /> : null}
    </View>
  )
}

/** What Cross does, on the button that stands for it. */
export function PlayPill({
  children,
  busy,
  outlined,
}: {
  children: string
  busy?: boolean
  outlined?: boolean
}) {
  const quiet = busy || outlined
  return (
    <View
      testID="play"
      className={cn(
        'h-[66px] min-w-[150px] flex-row items-center justify-center gap-[14px] rounded-full pr-[38px]',
        busy ? 'pl-[38px]' : 'pl-[20px]',
        outlined ? 'border-2 border-white/60 bg-white/10' : quiet ? 'bg-white/20' : 'bg-white',
      )}
    >
      {busy ? null : <Key button="cross" ink={quiet ? '#ffffff' : '#101010'} />}
      <Text className={cn('text-[27px] font-bold', quiet ? 'text-white' : 'text-[#101010]')}>
        {children}
      </Text>
    </View>
  )
}
