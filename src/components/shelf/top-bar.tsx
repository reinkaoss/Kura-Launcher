import { Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { UiIcon } from '@prosperokit/ui/primitives'
import { ChevronLeft, ChevronRight, ChevronsUpDown, type IconNode } from 'lucide'
import { isTile, SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { cn } from '@/lib/utils'
import { Hint, Key } from './controls'
import type { TabId as ShelfId } from './layout'
import { BOLD } from './lines'
import { LogoMark, systemColours, useLogo } from './system-badge'

/** More tabs than ever fit beside the clock. */
const ROOM = 14

/** The longest name a tab can be given, as the settings allow. */
export const NAME_LENGTH = 18

/** The widest a name is drawn, and the size of its letters, which are half bold. */
const TAB_WIDTH = 270
const LETTERS = 25 * BOLD
/** What is around the name of each: the field, whether it is seen or not, and the gap. */
const ROUND = 46
/** The room for a logo in the place of a name. */
const LOGO = { line: 24, block: 32, width: 111 }
/** What the tabs can take between L1 and R1, in the middle of a screen 1920 wide. */
const TABS_WIDTH = 990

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

/** A console, whose logo may be wider than its name. */
const isShort = (id: ShelfId) => SYSTEM_IDS.some((s) => s === id)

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
      (sum, id) =>
        sum +
        Math.min(
          TAB_WIDTH,
          Math.max(isShort(id) ? LOGO.width : 0, textWidth(shelfName(id, names), LETTERS)),
        ) +
        ROUND,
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
  /** The view with the ring, which has the tabs in a list at the left. */
  orbit: boolean
  clock?: boolean
  /** Says which buttons lead where. */
  hints: boolean
  /** Something was said that has not been looked at yet. */
  unread: boolean
  /** How many games there are, where that is not to be seen or some are left out. */
  count?: string
}

/** Says that there are more tabs on this side. */
function More({ icon, on }: { icon: IconNode; on: boolean }) {
  return on ? <UiIcon icon={icon} size={20} color="#ffffffb3" /> : null
}

/** One of the buttons beside the tabs. It is gone at the end of them, but its place stays. */
function Shoulder({ button, on }: { button: 'l1' | 'r1'; on: boolean }) {
  return (
    <View className={cn('w-[48px] items-center', !on && 'opacity-0')}>
      <Key button={button} bare />
    </View>
  )
}

/** The colours of the tab that is open, and what it says. */
const PLAIN = { color: '#ffffff', ink: '#0c0d10', own: false }

function Tab({ id, on, name }: { id: ShelfId; on: boolean; name: string }) {
  const console = SYSTEM_IDS.find((s) => s === id && !isTile(s))
  const { color, ink, own } = console ? systemColours(console) : PLAIN
  const written = on ? ink : '#ffffff'
  return (
    <View
      testID={`tab-${id}`}
      className="h-[50px] justify-center rounded-[12px] px-[20px] transition-colors duration-200"
      style={{ backgroundColor: on ? color : '#ffffff00', opacity: on ? 1 : 0.72 }}
    >
      {console && name === defaultShelfName(id) ? (
        <TabLogo id={console} name={name} ink={written} own={on && own} />
      ) : (
        <TabName ink={written}>{name}</TabName>
      )}
    </View>
  )
}

function TabName({ children, ink }: { children: string; ink: string }) {
  return (
    <Text
      numberOfLines={1}
      className="max-w-[270px] text-[25px] font-semibold"
      style={{ color: ink }}
    >
      {children}
    </Text>
  )
}

/** The logo of a console, or its name when there is none, or none that can be drawn in one colour. */
function TabLogo({
  id,
  name,
  ink,
  own,
}: {
  id: SystemId
  name: string
  ink: string
  own?: boolean
}) {
  const { logo } = useLogo(id)
  if (!logo || logo.kind === 'field') return <TabName ink={ink}>{name}</TabName>
  const height = logo.ratio / (logo.part ?? 1) < 3 ? LOGO.block : LOGO.line
  return <LogoMark id={id} height={height} widest={LOGO.width} ink={own ? undefined : ink} />
}

/** Nothing in it takes the focus: each part of it has a button of its own. */
export function TopBar({
  shelves,
  current,
  names,
  orbit,
  clock = true,
  hints,
  unread,
  count,
}: TopBarProps) {
  const now = useClock()
  const tabs = tabsFor(shelves, current, names)
  return (
    <View testID="top-bar" className="h-[120px]">
      {orbit ? (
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
        <View className="absolute left-0 right-0 top-[52px] h-[60px] flex-row items-center justify-center gap-[14px]">
          <Shoulder button="l1" on={current !== shelves[0] && shelves.length > 1} />
          <More icon={ChevronLeft} on={tabs[0] !== shelves[0]} />
          <View className="flex-row items-center gap-[6px]">
            {tabs.map((id) => (
              <Tab key={id} id={id} on={id === current} name={shelfName(id, names)} />
            ))}
          </View>
          <More icon={ChevronRight} on={tabs.at(-1) !== shelves.at(-1)} />
          <Shoulder button="r1" on={current !== shelves.at(-1) && shelves.length > 1} />
        </View>
      )}
      {count ? (
        <Text
          testID="count"
          className="absolute left-0 right-0 top-[120px] text-center text-[22px] font-medium text-white/80"
        >
          {count}
        </Text>
      ) : null}
      <View className="absolute left-[96px] top-[52px] h-[60px] flex-row items-center gap-[32px]">
        {hints || unread ? (
          <View testID="menu-hint" className="h-[36px] min-w-[14px] justify-center">
            {hints ? <Hint button="touchpad" label="Menu" /> : null}
            {unread ? (
              <View
                testID="unread"
                className={cn(
                  'absolute h-[19px] w-[19px] rounded-full border-[3px] border-[#0a0b0e] bg-[#ff5a5f]',
                  hints ? 'left-[24px] top-[-4px]' : 'left-0 top-[9px]',
                )}
              />
            ) : null}
          </View>
        ) : null}
        {hints ? <Hint button="triangle" label="View" /> : null}
      </View>
      {clock ? (
        <View className="absolute right-[96px] top-[52px] h-[60px] justify-center">
          <Text className="text-[27px] font-semibold text-white">{formatClock(now)}</Text>
        </View>
      ) : null}
    </View>
  )
}
