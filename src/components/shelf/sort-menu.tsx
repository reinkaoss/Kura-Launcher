import { FocusScope, type NativeHandle, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { Gamepad2, LayoutGrid, Tag } from 'lucide'
import { type ReactNode, type RefObject, useState } from 'react'
import { MenuRow } from '@/components/ui/dropdown-menu'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS, system } from '@/lib/systems'
import { BASIC, Controls } from './controls'
import { PANEL, PANEL_TITLE, PanelList } from './game-panel'
import {
  countOf,
  type Filter,
  filterGames,
  type Layout,
  type Preferences,
  type Sort,
  sortLabels,
  sorts,
  statuses,
  statusLabel,
} from './layout'

type Page = 'menu' | 'system' | 'status'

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
  view,
  onView,
  again,
  sortable,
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
  view: Layout
  /** Opens the panel for the views. */
  onView: () => void
  /** It comes back from there. */
  again: boolean
  /** There is more than one game to put in order. */
  sortable: boolean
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
  const titles = { menu: name, system: 'Console', status: 'Status' }
  /** The order is what most come for; without one it begins at the top. */
  const first = from === 'menu' && !again && sortable && sort !== undefined
  return (
    <Overlay dim={false} align="none" onBack={back} testID="sort-menu">
      <FocusScope key={page} {...focus} className={PANEL}>
        <View className="gap-2 px-5">
          <View className="h-[48px] flex-row items-center justify-between">
            <Text numberOfLines={1} className="text-base font-normal text-white/80">
              {page === 'menu' ? 'View and sort' : name}
            </Text>
            <Text testID="sort-count" className="text-base text-white/80">
              {shown === games.length ? countOf(games) : `${shown} of ${countOf(games)}`}
            </Text>
          </View>
          <Text numberOfLines={1} className={PANEL_TITLE}>
            {titles[page]}
          </Text>
        </View>
        {page === 'menu' ? (
          <View className="flex-1">
            <MenuRow
              testID="open-view"
              icon={LayoutGrid}
              autoFocus={from === 'menu' && !first}
              shortcut={view}
              onPress={onView}
            >
              View
            </MenuRow>
            {sort && sortable ? (
              <>
                <Heading>Sort by</Heading>
                {sorts.map((order) => (
                  <MenuRow
                    key={order}
                    testID={`sort-${order}`}
                    indicator="check"
                    checked={order === sort}
                    autoFocus={first && order === sort}
                    onPress={() => onSort(order)}
                  >
                    {sortLabels[order]}
                  </MenuRow>
                ))}
              </>
            ) : null}
            {sortable ? <Heading>Show</Heading> : null}
            {sortable && (present.length > 1 || filter.system) ? (
              <MenuRow
                testID="filter-system"
                icon={Gamepad2}
                autoFocus={from === 'system'}
                shortcut={filter.system ? system(filter.system).short : 'All consoles'}
                onPress={() => setPage('system')}
              >
                Console
              </MenuRow>
            ) : null}
            {sortable ? (
              <MenuRow
                testID="filter-status"
                icon={Tag}
                autoFocus={from === 'status'}
                shortcut={filter.status ? statusLabel(filter.status) : 'Any status'}
                onPress={() => setPage('status')}
              >
                Status
              </MenuRow>
            ) : null}
            {sort && sortable ? (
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
        <View className="px-5">
          <Controls items={BASIC} />
        </View>
      </FocusScope>
    </Overlay>
  )
}
