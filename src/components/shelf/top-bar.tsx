import { Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { ButtonGlyph, UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { type IconNode, Settings } from 'lucide'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { textWidth } from '@/lib/titles'
import { useProfile } from '@/lib/use-profile'
import { cn } from '@/lib/utils'
import { Avatar } from './avatar'
import type { TabId as ShelfId } from './layout'

export const lens: IconNode = [
  ['circle', { cx: '10', cy: '10', r: '7.25' }],
  ['path', { d: 'M15.2 15.2 21.5 21.5' }],
]

/** More tabs than ever fit beside the clock. */
const ROOM = 14

/** The longest name a tab can be given, as the settings allow. */
export const NAME_LENGTH = 18

/** The widest a tab is drawn, the size of its letters, and what is between two tabs. */
const TAB_WIDTH = 330
const LETTERS = 32
const GAP = 28
/** What the ring around the current tab adds to it. */
const RING = 52
/** What the tabs can take between L1 and R1, on a screen 1920 wide. */
const TABS_WIDTH = 1130

export function defaultShelfName(id: ShelfId): string {
  if (id === 'all') return 'All games'
  if (id === 'recent') return 'Continue Playing'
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
      (sum, id) => sum + Math.min(TAB_WIDTH, textWidth(shelfName(id, names), LETTERS)) + GAP,
      RING,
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
  onSearch: () => void
  onProfile: () => void
  onSettings: () => void
}

export function TopBar({
  shelves,
  current,
  names,
  clock = true,
  onSearch,
  onProfile,
  onSettings,
}: TopBarProps) {
  const now = useClock()
  const profile = useProfile()
  return (
    <View className="h-[120px] flex-row items-center gap-6 px-[96px]">
      <View className="flex-1 flex-row items-center gap-7 overflow-hidden">
        {shelves.length > 1 ? <ButtonGlyph button="l1" size={40} /> : null}
        {tabsFor(shelves, current, names).map((id) => (
          <View
            key={id}
            className={id === current ? 'rounded-full border-2 border-white/60 px-6 py-2' : ''}
          >
            <Text
              testID={`tab-${id}`}
              numberOfLines={1}
              className={cn(
                'max-w-[330px] text-xl',
                id === current ? 'font-bold text-white' : 'font-light text-white/80',
              )}
            >
              {shelfName(id, names)}
            </Text>
          </View>
        ))}
        {shelves.length > 1 ? <ButtonGlyph button="r1" size={40} /> : null}
      </View>
      <Pressable
        testID="open-search"
        onPress={onSearch}
        className="h-[64px] w-[64px] items-center justify-center rounded-full transition-all duration-150 focus:bg-ps-selection"
      >
        {({ focused }) => (
          <UiIcon icon={lens} size={36} color={focused ? colors.onSelection : colors.text} />
        )}
      </Pressable>
      <Pressable
        testID="open-settings"
        onPress={onSettings}
        className="h-[64px] w-[64px] items-center justify-center rounded-full transition-all duration-150 focus:bg-ps-selection"
      >
        {({ focused }) => (
          <UiIcon icon={Settings} size={34} color={focused ? colors.onSelection : colors.text} />
        )}
      </Pressable>
      <Pressable
        testID="open-profile"
        onPress={onProfile}
        className="h-[64px] w-[64px] items-center justify-center rounded-full transition-all duration-150 focus:ring-[3px] focus:ring-ps-focus"
      >
        <Avatar profile={profile} size={52} />
      </Pressable>
      {clock ? (
        <Text className="ml-3 text-xl font-light text-white">{formatClock(now)}</Text>
      ) : null}
    </View>
  )
}
