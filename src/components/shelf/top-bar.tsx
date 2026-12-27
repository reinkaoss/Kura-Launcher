import { Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { ChevronLeft, ChevronRight, type IconNode, Settings } from 'lucide'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { useProfile } from '@/lib/use-profile'
import { cn } from '@/lib/utils'
import { Avatar } from './avatar'
import { Key } from './controls'
import type { TabId as ShelfId } from './layout'
import { BOLD } from './lines'

export const lens: IconNode = [
  ['circle', { cx: '10', cy: '10', r: '7.25' }],
  ['path', { d: 'M15.2 15.2 21.5 21.5' }],
]

/** More tabs than ever fit beside the clock. */
const ROOM = 14

/** The longest name a tab can be given, as the settings allow. */
export const NAME_LENGTH = 18

/** The widest a tab is drawn, and the size of its letters, with room for them to be bold. */
const TAB_WIDTH = 330
const LETTERS = 32 * BOLD
/** What is around the name of each. The same for all, so that none moves with the ring. */
const ROUND = 40
/** What the tabs can take between L1 and R1, on a screen 1920 wide. */
const TABS_WIDTH = 1210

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
  clock?: boolean
  /** One of the buttons on the right has the focus. */
  onFocus: () => void
  onSearch: () => void
  onProfile: () => void
  onSettings: () => void
}

/** Says that there are more tabs on this side. */
function More({ icon, on }: { icon: IconNode; on: boolean }) {
  return (
    <View className="w-[24px]">
      {on ? <UiIcon icon={icon} size={24} color="#ffffffb3" /> : null}
    </View>
  )
}

const ROUND_BUTTON =
  'h-[64px] w-[64px] items-center justify-center rounded-full transition-all duration-150 focus:bg-ps-selection focus:ring-[5px] focus:ring-ps-accent-strong focus:ring-offset-4'

export function TopBar({
  shelves,
  current,
  names,
  clock = true,
  onFocus,
  onSearch,
  onProfile,
  onSettings,
}: TopBarProps) {
  const now = useClock()
  const profile = useProfile()
  const tabs = tabsFor(shelves, current, names)
  const several = shelves.length > 1
  return (
    <View className="h-[120px] flex-row items-center gap-6 px-[96px]">
      <View className="flex-1 flex-row items-center overflow-hidden">
        {several ? (
          <View className={current === shelves[0] ? 'opacity-35' : ''}>
            <Key button="l1" />
          </View>
        ) : null}
        <More icon={ChevronLeft} on={tabs[0] !== shelves[0]} />
        {tabs.map((id) => (
          <View
            key={id}
            className={cn(
              'rounded-full border-2 px-[18px] py-2',
              id === current ? 'border-white/85 bg-white/15' : 'border-transparent',
            )}
          >
            {/* Never seen. It keeps the room for the bold name, so that no tab moves with it. */}
            <Text numberOfLines={1} className="max-w-[330px] text-xl font-bold opacity-0">
              {shelfName(id, names)}
            </Text>
            <View className="absolute bottom-0 left-0 right-0 top-0 items-center justify-center">
              <Text
                testID={`tab-${id}`}
                numberOfLines={1}
                className={cn(
                  'max-w-[330px] text-xl',
                  id === current ? 'font-bold text-white' : 'font-normal text-white/95',
                )}
              >
                {shelfName(id, names)}
              </Text>
            </View>
          </View>
        ))}
        <More icon={ChevronRight} on={tabs.at(-1) !== shelves.at(-1)} />
        {several ? (
          <View className={current === shelves.at(-1) ? 'opacity-35' : ''}>
            <Key button="r1" />
          </View>
        ) : null}
      </View>
      <Pressable testID="open-search" onFocus={onFocus} onPress={onSearch} className={ROUND_BUTTON}>
        {({ focused }) => (
          <UiIcon icon={lens} size={36} color={focused ? colors.onSelection : colors.text} />
        )}
      </Pressable>
      <Pressable
        testID="open-settings"
        onFocus={onFocus}
        onPress={onSettings}
        className={ROUND_BUTTON}
      >
        {({ focused }) => (
          <UiIcon icon={Settings} size={34} color={focused ? colors.onSelection : colors.text} />
        )}
      </Pressable>
      <Pressable
        testID="open-profile"
        onFocus={onFocus}
        onPress={onProfile}
        className={ROUND_BUTTON}
      >
        <Avatar profile={profile} size={52} />
      </Pressable>
      {clock ? (
        <Text className="ml-3 text-xl font-light text-white">{formatClock(now)}</Text>
      ) : null}
    </View>
  )
}
