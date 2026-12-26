import { Pressable, Text, View } from '@prosperokit/react'
import { formatClock, useClock } from '@prosperokit/ui'
import { ButtonGlyph, UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { Settings } from 'lucide'
import type { ShelfId } from '@/lib/games'
import { system } from '@/lib/systems'
import { cn } from '@/lib/utils'

/** Tabs that fit beside the clock. */
const ROOM = 7

/** The longest name a tab can be given, as the settings allow. */
export const NAME_LENGTH = 18

/** The widest a tab is drawn, and a guess at what each letter of its name takes. */
const TAB_WIDTH = 260
const LETTER_WIDTH = 16
const GAP = 32
/** What the tabs can take between L1 and R1, on a screen 1920 wide. */
const TABS_WIDTH = 1300

export function defaultShelfName(id: ShelfId): string {
  return id === 'all' ? 'All games' : system(id).short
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
      (sum, id) => sum + Math.min(TAB_WIDTH, shelfName(id, names).length * LETTER_WIDTH) + GAP,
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
  onSettings: () => void
}

export function TopBar({ shelves, current, names, onSettings }: TopBarProps) {
  const now = useClock()
  return (
    <View className="h-[108px] flex-row items-center gap-8 px-[96px]">
      <View className="flex-1 flex-row items-center gap-8 overflow-hidden">
        {shelves.length > 1 ? <ButtonGlyph button="l1" size={40} /> : null}
        {tabsFor(shelves, current, names).map((id) => (
          <Text
            key={id}
            testID={`tab-${id}`}
            numberOfLines={1}
            className={cn(
              'max-w-[260px] text-lg',
              id === current ? 'font-semibold text-ps-text' : 'text-ps-text-muted',
            )}
          >
            {shelfName(id, names)}
          </Text>
        ))}
        {shelves.length > 1 ? <ButtonGlyph button="r1" size={40} /> : null}
      </View>
      <Pressable
        testID="open-settings"
        onPress={onSettings}
        className="h-[64px] w-[64px] items-center justify-center rounded-full transition-all duration-150 focus:bg-ps-selection"
      >
        {({ focused }) => (
          <UiIcon icon={Settings} size={34} color={focused ? colors.onSelection : colors.text} />
        )}
      </Pressable>
      <Text className="text-xl text-ps-text">{formatClock(now)}</Text>
    </View>
  )
}
