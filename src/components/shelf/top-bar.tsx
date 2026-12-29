import { Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { UiIcon } from '@prosperokit/ui/primitives'
import { ChevronLeft, ChevronRight, ChevronsUpDown, type IconNode } from 'lucide'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { cn } from '@/lib/utils'
import { Hint, Key } from './controls'
import { type Layout, type TabId as ShelfId, UNSORTED } from './layout'
import { BOLD } from './lines'

/** More tabs than ever fit beside the clock. */
const ROOM = 14

/** The longest name a tab can be given, as the settings allow. */
export const NAME_LENGTH = 18

/** The widest a name is drawn, and the size of its letters, which are half bold. */
const TAB_WIDTH = 270
const LETTERS = 26 * BOLD
/** What is around the name of each: the pill, whether it is seen or not. */
const ROUND = 56
/** What the tabs can take between L1 and R1, in the middle of a screen 1920 wide. */
const TABS_WIDTH = 900

export function defaultShelfName(id: ShelfId): string {
  if (id === 'all') return 'All games'
  if (id === 'recent') return 'Continue playing'
  const platform = SYSTEM_IDS.find((s) => s === id)
  return platform ? system(platform).short : 'Collection'
}

/** Your own name for a tab when you gave it one, otherwise the normal one. */
export function shelfName(id: ShelfId, names?: Record<string, string>): string {
  return names?.[id]?.trim() || defaultShelfName(id)
}

/** The names after one tab was given a new one. An empty name, or the normal one, puts it back. */
export function renameShelf(
  names: Record<string, string>,
  id: ShelfId,
  typed: string,
): Record<string, string> {
  const { [id]: _, ...rest } = names
  const name = typed.trim().slice(0, NAME_LENGTH).trim()
  return name && name !== defaultShelfName(id) ? { ...rest, [id]: name } : rest
}

/** The tabs around the current one, when there are too many to show. */
export function visibleTabs(shelves: ShelfId[], current: ShelfId, room = ROOM): ShelfId[] {
  const at = Math.max(0, shelves.indexOf(current))
  const first = Math.max(0, Math.min(at - Math.floor(room / 2), shelves.length - room))
  return shelves.slice(first, first + room)
}

/** The tabs to draw: fewer of them when long names would not leave room for the clock. */
export function tabsFor(
  shelves: ShelfId[],
  current: ShelfId,
  names: Record<string, string> = {},
  width = TABS_WIDTH,
): ShelfId[] {
  for (let room = ROOM; room > 1; room--) {
    const tabs = visibleTabs(shelves, current, room)
    const taken = tabs.reduce(
      (sum, id) => sum + Math.min(TAB_WIDTH, textWidth(shelfName(id, names), LETTERS)) + ROUND,
      0,
    )
    if (taken <= width) return tabs
  }
  return visibleTabs(shelves, current, 1)
}

interface TopBarProps {
  shelves: ShelfId[]
  current: ShelfId
  /** Your own names for the tabs, from the settings. */
  names: Record<string, string>
  /** How the tab shows its games. */
  view: Layout
  clock?: boolean
  /** Says which buttons lead where. */
  hints: boolean
  /** Something was said that has not been looked at yet. */
  unread: boolean
  /** What the button for sorting says, on a tab where there is something to sort. */
  sort?: string
}

/** Says that there are more tabs on this side. */
function More({ icon, on }: { icon: IconNode; on: boolean }) {
  return (
    <View className="w-[20px]">
      {on ? <UiIcon icon={icon} size={20} color="#ffffffb3" /> : null}
    </View>
  )
}

/** One of the buttons beside the tabs. It is gone at the end of them, but its place stays. */
function Shoulder({ button, on }: { button: 'l1' | 'r1'; on: boolean }) {
  return (
    <View className={cn('w-[48px] items-center', !on && 'opacity-0')}>
      <Key button={button} bare />
    </View>
  )
}

/** Nothing in it takes the focus: each part of it has a button of its own. */
export function TopBar({
  shelves,
  current,
  names,
  view,
  clock = true,
  hints,
  unread,
  sort,
}: TopBarProps) {
  const now = useClock()
  const tabs = tabsFor(shelves, current, names)
  return (
    <View testID="top-bar" className="h-[120px]">
      {view === 'Orbit' ? (
        <View className="absolute left-[96px] top-[174px]">
          {visibleTabs(shelves, current, 5).map((id) => (
            <View
              key={id}
              className={cn('h-[50px] flex-row items-center gap-4', id !== current && 'opacity-70')}
            >
              <View
                className="w-[30px] h-[14px] border-2 rounded-full border-white"
                style={{ transform: [{ rotate: '10deg' }] }}
              />
              <Text
                numberOfLines={1}
                testID={`tab-${id}`}
                className={cn(
                  'max-w-[340px] text-[27px] text-white',
                  id === current && 'font-semibold',
                )}
              >
                {shelfName(id, names)}
              </Text>
              {id === current ? <UiIcon icon={ChevronsUpDown} size={24} color="#ffffff" /> : null}
            </View>
          ))}
        </View>
      ) : (
        <View className="absolute left-0 right-0 top-[45px] h-[72px] flex-row items-center justify-center">
          <Shoulder button="l1" on={current !== shelves[0] && shelves.length > 1} />
          <More icon={ChevronLeft} on={tabs[0] !== shelves[0]} />
          {tabs.map((id) => (
            <View
              key={id}
              className={cn(
                'h-[60px] justify-center rounded-full px-[28px]',
                id === current && 'bg-white/20',
              )}
            >
              <Text
                testID={`tab-${id}`}
                numberOfLines={1}
                className={cn(
                  'max-w-[270px] text-[26px] font-semibold',
                  id === current ? 'text-white' : 'text-white/95',
                )}
              >
                {shelfName(id, names)}
              </Text>
            </View>
          ))}
          <More icon={ChevronRight} on={tabs.at(-1) !== shelves.at(-1)} />
          <Shoulder button="r1" on={current !== shelves.at(-1) && shelves.length > 1} />
        </View>
      )}
      <View className="absolute left-[96px] top-[45px] h-[72px] flex-row items-center gap-9">
        {hints || unread ? (
          <View testID="menu-hint" className="h-[36px] min-w-[14px] justify-center">
            {hints ? <Hint button="circle" label="Menu" /> : null}
            {unread ? (
              <View
                testID="unread"
                className={cn(
                  'absolute h-[14px] w-[14px] rounded-full bg-[#ff5a52]',
                  hints ? 'left-[26px] top-[-4px]' : 'left-0 top-[11px]',
                )}
              />
            ) : null}
          </View>
        ) : null}
        {/* That games are left out is said in any case. */}
        {hints && sort ? <Hint button="touchpad" label={sort} /> : null}
        {!hints && sort && sort !== UNSORTED ? (
          <Text className="text-[26px] font-semibold text-white">{sort}</Text>
        ) : null}
      </View>
      <View className="absolute right-[94px] top-[45px] h-[72px] flex-row items-center gap-10">
        {hints ? <Hint button="square" label={view === 'Orbit' ? 'All rings' : view} /> : null}
        {clock ? (
          <Text className="text-[28px] font-bold text-white">{formatClock(now)}</Text>
        ) : null}
      </View>
    </View>
  )
}
