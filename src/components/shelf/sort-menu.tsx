import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { Overlay, UiIcon, useDialogFocus } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { Gamepad2, ListFilter, Tag } from 'lucide'
import { type ReactNode, type RefObject, useState } from 'react'
import { MenuRow } from '@/components/ui/dropdown-menu'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { cn } from '@/lib/utils'
import { BASIC, Controls, Key } from './controls'
import { PANEL, PanelList } from './game-panel'
import {
  countOf,
  type Filter,
  filterGames,
  type Preferences,
  type Sort,
  sortLabels,
  sortSummary,
  sorts,
  statuses,
  statusLabel,
} from './layout'

type Page = 'menu' | 'system' | 'status'

/** Opens the menu, and says how the tab is sorted and filtered now. */
export function SortButton({
  sort,
  filter,
  handle,
  down,
  right,
  hint,
  onFocus,
  onPress,
}: {
  sort: Sort
  filter: Filter
  handle: RefObject<NativeHandle | null>
  down: RefObject<NativeHandle | null>
  right: RefObject<NativeHandle | null>
  /** Whether to say which button opens it. */
  hint: boolean
  onFocus: () => void
  onPress: () => void
}) {
  const summary = sortSummary(sort, filter)
  return (
    <Pressable
      ref={handle}
      testID="open-sort"
      nextFocusDown={down}
      nextFocusLeft={handle}
      nextFocusRight={right}
      onFocus={onFocus}
      onPress={onPress}
      className={cn(
        'h-[56px] flex-row items-center gap-3 rounded-full px-6 transition-all duration-150 focus:bg-ps-selection focus:ring-[5px] focus:ring-ps-accent-strong focus:ring-offset-4',
        // Dark, to be read on any picture; brighter while it is not as usual.
        summary ? 'border-2 border-white/60 bg-black/75' : 'bg-black/70',
      )}
    >
      {({ focused }) => (
        <>
          <UiIcon icon={ListFilter} size={26} color={focused ? colors.onSelection : colors.text} />
          <Text className={cn('text-base', focused ? 'text-ps-on-selection' : 'text-white')}>
            {summary || 'Sort and filter'}
          </Text>
          {/* Opens it from anywhere on the tab. With the focus here it is Cross. */}
          {hint ? (
            <View className={focused ? 'opacity-0' : ''}>
              <Key button="touchpad" />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return <Text className="px-5 pb-1 pt-4 text-sm text-white/70">{children}</Text>
}

/** Everything in it works at once, so that the shelf beside it shows what it does. */
export function SortMenu({
  anchor,
  name,
  games,
  preferences,
  sort,
  filter,
  onSort,
  onFilter,
  close,
  sample,
}: {
  anchor: RefObject<NativeHandle | null>
  name: string
  /** All of the tab. */
  games: Game[]
  preferences: Preferences
  /** Not on a tab with an order of its own. */
  sort?: Sort
  filter: Filter
  onSort: (sort: Sort) => void
  onFilter: (filter: Filter) => void
  close: () => void
  sample: boolean
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const [page, setPage] = useState<Page>('menu')
  // The row a page was opened from takes the focus again.
  const [from, setFrom] = useState<Page>('menu')
  const back = () => {
    if (page === 'menu') return close()
    setFrom(page)
    setPage('menu')
  }
  const choose = (next: Filter) => {
    onFilter(next)
    back()
  }
  const count = (other: Filter) => filterGames(games, other, preferences).length
  const present = SYSTEM_IDS.filter((id) => games.some((g) => g.system === id))
  const shown = count(filter)
  const titles = { menu: 'Sort and filter', system: 'Console', status: 'Status' }
  return (
    <Overlay dim={false} align="none" onBack={back} testID="sort-menu">
      <FocusScope key={page} {...focus} className={PANEL}>
        <View className="gap-2 px-5">
          <View className="h-[48px] flex-row items-center justify-between">
            <Text numberOfLines={1} className="text-base font-normal text-white/80">
              {name}
            </Text>
            <Text testID="sort-count" className="text-base text-white/80">
              {shown === games.length ? countOf(games) : `${shown} of ${countOf(games)}`}
            </Text>
          </View>
          <Text className="font-light text-ps-text" style={{ fontSize: 40, lineHeight: 54 }}>
            {titles[page]}
          </Text>
        </View>
        {page === 'menu' ? (
          <View className="flex-1">
            {sort ? (
              <>
                <Heading>Sort by</Heading>
                {sorts.map((order) => (
                  <MenuRow
                    key={order}
                    testID={`sort-${order}`}
                    indicator="check"
                    checked={order === sort}
                    autoFocus={from === 'menu' && order === sort}
                    onPress={() => onSort(order)}
                  >
                    {sortLabels[order]}
                  </MenuRow>
                ))}
              </>
            ) : null}
            <Heading>Show</Heading>
            {present.length > 1 || filter.system ? (
              <MenuRow
                testID="filter-system"
                icon={Gamepad2}
                autoFocus={from === 'system' || (from === 'menu' && !sort)}
                shortcut={filter.system ? system(filter.system).short : 'All consoles'}
                onPress={() => setPage('system')}
              >
                Console
              </MenuRow>
            ) : null}
            <MenuRow
              testID="filter-status"
              icon={Tag}
              autoFocus={from === 'status' || (from === 'menu' && !sort && present.length < 2)}
              shortcut={filter.status ? statusLabel(filter.status) : 'Any status'}
              onPress={() => setPage('status')}
            >
              Status
            </MenuRow>
            {sort ? (
              <Text className="px-5 pt-5 text-sm text-white/70">
                {sample
                  ? 'What you pin stays first. Last played uses sample dates here.'
                  : 'What you pin stays first.'}
              </Text>
            ) : null}
          </View>
        ) : null}
        {page === 'system' ? (
          <PanelList>
            {[undefined, ...present].map((id) => (
              <MenuRow
                key={id ?? 'all'}
                testID={`show-${id ?? 'all'}`}
                indicator="check"
                checked={id === filter.system}
                autoFocus={id === filter.system}
                shortcut={String(count({ ...filter, system: id }))}
                onPress={() => choose({ ...filter, system: id })}
              >
                {id ? system(id).name : 'All consoles'}
              </MenuRow>
            ))}
          </PanelList>
        ) : null}
        {page === 'status' ? (
          <View className="flex-1">
            {[undefined, ...statuses, 'None' as const].map((status) => (
              <MenuRow
                key={status ?? 'any'}
                testID={`show-${status ?? 'any'}`}
                indicator="check"
                checked={status === filter.status}
                autoFocus={status === filter.status}
                shortcut={String(count({ ...filter, status }))}
                onPress={() => choose({ ...filter, status })}
              >
                {status ? statusLabel(status) : 'Any status'}
              </MenuRow>
            ))}
          </View>
        ) : null}
        <View className="flex-row justify-end px-5">
          <Controls items={BASIC} />
        </View>
      </FocusScope>
    </Overlay>
  )
}
