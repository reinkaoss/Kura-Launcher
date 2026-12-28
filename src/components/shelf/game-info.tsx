import { Text, View } from '@prosperokit/react'
import type { HintItem } from '@prosperokit/ui/primitives'
import type { Game } from '@/lib/games'
import { played } from '@/lib/stats'
import { isTile, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { useStats } from '@/lib/use-stats'
import { cn } from '@/lib/utils'
import { Hint, Key } from './controls'
import type { CaseView } from './layout'
import { BOLD } from './lines'
import { Logo } from './logo'

/** Where the focus is on the home screen: the games, or the row of buttons that Circle opens. */
export type Area = 'cases' | 'dock'

/** From the edge of the screen, and what a panel at the right leaves of it. */
const MARGIN = 96
const WIDE = 1920 - 2 * MARGIN
const BESIDE_PANEL = 1200 - 2 * (MARGIN / 2)
/** On the bookshelf the buttons are beside the text. */
const LEFT_OF_BUTTONS = 1100

/** Fades in, and is gone at once. */
export const fade = (shown: boolean, reduced: boolean) =>
  cn(!shown && 'opacity-0', shown && !reduced && 'transition-all duration-200')

/** The game in focus, below its case: what it is called, and what is known about it. */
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
  view: CaseView
  /** Not while the next case is on its way. */
  shown: boolean
  /** A panel covers the right of the screen, and the cases have moved over for it. */
  aside: boolean
  reduced: boolean
  /** Its logo stands in the place of its title. */
  logo: boolean
  showStats: boolean
  description: boolean
  /** What else there is to say, such as that you are playing it. */
  notes: string[]
}) {
  // Nothing is asked of the console that is not shown.
  const { stats } = useStats(showStats ? game : undefined)
  const middle = view === 'Showcase'
  const width = aside ? BESIDE_PANEL : middle ? WIDE : LEFT_OF_BUTTONS
  const most = middle ? 50 : 54
  const size = Math.max(34, Math.min(most, Math.floor(width / textWidth(game.title, BOLD))))
  const facts = [
    system(game.system).short,
    ...(showStats && stats && !isTile(game.system)
      ? [
          stats.playSeconds !== undefined && played(stats.playSeconds),
          stats.trophies?.total && `${stats.trophies.earned} of ${stats.trophies.total} trophies`,
        ]
      : []),
    ...notes,
  ].filter((fact): fact is string => Boolean(fact))
  const title = (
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
      className={cn('absolute gap-1', middle && 'items-center', fade(shown, reduced))}
      style={{ width, left: middle && aside ? MARGIN / 2 : MARGIN, top: middle ? 811 : 852 }}
    >
      <View testID="title-slot" className="h-[72px] justify-center">
        {logo && game.logo ? (
          <Logo key={game.logo} source={game.logo}>
            {title}
          </Logo>
        ) : (
          title
        )}
      </View>
      <View testID="facts" className="h-[38px] flex-row items-center gap-8">
        {facts.map((fact) => (
          <Text key={fact} numberOfLines={1} className="text-[26px] font-medium text-white/80">
            {fact}
          </Text>
        ))}
      </View>
      {!middle && description && game.about ? (
        <Text
          testID="about"
          numberOfLines={1}
          className="mt-1 text-[26px] font-medium text-white/80"
          style={{ width }}
        >
          {game.about}
        </Text>
      ) : null}
    </View>
  )
}

/** What the buttons do to the game in focus. Each has one of its own, so none takes the focus. */
export function Actions({
  shown,
  reduced,
  place,
  hints,
  details,
  play,
  missing,
  busy,
}: {
  shown: boolean
  reduced: boolean
  /** Below the text in the middle, at the right beside it, or at the end of a page of covers. */
  place: 'middle' | 'right' | 'low'
  hints: boolean
  /** The button that opens the page of the game. */
  details: HintItem['button']
  /** What Cross does to it, if anything. */
  play?: string
  /** It is not on this console. */
  missing: boolean
  /** Said in its place while the game is being started. */
  busy?: string
}) {
  const says = busy ?? play
  return (
    <View
      testID="actions"
      className={cn(
        'absolute h-[68px] flex-row items-center gap-[46px]',
        place === 'middle' ? 'left-0 right-0 justify-center' : 'right-[94px]',
        fade(shown, reduced),
      )}
      style={{ top: place === 'middle' ? 960 : place === 'right' ? 951 : 992 }}
    >
      {hints && !busy ? <Hint button={details} label="Details" /> : null}
      {says ? (
        <View
          testID="play"
          className={cn(
            'h-[68px] min-w-[172px] flex-row items-center justify-center gap-3 rounded-full px-8',
            busy ? 'bg-white/20' : 'bg-white',
          )}
        >
          {busy ? null : <Key button="cross" ink="#101010" />}
          <Text className={cn('text-[28px] font-bold', busy ? 'text-white' : 'text-[#101010]')}>
            {says}
          </Text>
        </View>
      ) : missing ? (
        <View className="h-[68px] items-center justify-center rounded-full border-2 border-white/40 px-8">
          <Text className="text-[26px] font-semibold text-white/80">Not installed</Text>
        </View>
      ) : null}
      {hints && !busy ? <Hint button="options" label="Options" /> : null}
    </View>
  )
}
