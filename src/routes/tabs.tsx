import {
  type NativeHandle,
  Pressable,
  ScrollView,
  Text,
  usePadButton,
  View,
} from '@prosperokit/react'
import { createFileRoute } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Controls } from '@/components/shelf/controls'
import { boxSize, Cover } from '@/components/shelf/cover'
import { createCollection, lastPlace, useHistory, useLocalLibrary } from '@/components/shelf/home'
import { askText } from '@/components/shelf/keyboard'
import {
  countOf,
  cycleSort,
  cycleView,
  defaults,
  dimensions,
  emptyText,
  gamesForTab,
  homeTabs,
  isCases,
  type Layout,
  moveTab,
  orderedTabs,
  removeCollection,
  type TabId as ShelfId,
  type Sort,
  sortFor,
  sortLabels,
  tabNames,
  viewFor,
  viewLines,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { defaultShelfName, NAME_LENGTH, renameShelf, shelfName } from '@/components/shelf/top-bar'
import { toast } from '@/components/ui/toast'
import type { Game } from '@/lib/games'
import { cue } from '@/lib/sounds'
import { system } from '@/lib/systems'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/tabs')({ component: TabsPage })

/** From the top of one tab to the top of the next. */
const PITCH = 82

function TabsPage() {
  const list = useRef<NativeHandle>(null)
  const { games, settings, update } = useLocalLibrary()
  const history = useHistory(games)
  const { preferences, save } = useLayout()
  const names = tabNames(settings.tabNames, preferences)
  const ids = homeTabs(games, preferences)
  const tabs = orderedTabs(ids, preferences, true)
  const [current, setCurrent] = useState<ShelfId>(() => lastPlace()?.shelf ?? 'all')
  const selected = tabs.includes(current) ? current : 'all'
  const hidden = preferences.hidden.includes(selected)
  const layout = viewFor(preferences, selected)
  const examples = gamesForTab(games, selected, preferences, history)
  const [onReset, setOnReset] = useState(false)
  const [reset, setReset] = useState(false)
  const group = preferences.collections.find((c) => c.id === selected)
  const [deleting, setDeleting] = useState<string>()
  usePadButton('l2', async () => {
    if (onReset) return
    const id = await createCollection(preferences, save)
    if (!id) return
    cue('enter')
    // A new row takes the focus when it is the current one. It is at the end.
    setCurrent(id)
    list.current?.scrollTo?.({ y: tabs.length * PITCH, animated: true })
  })
  usePadButton('r2', () => {
    if (!group || onReset) return
    cue('enter')
    if (deleting !== group.id) {
      setDeleting(group.id)
      return
    }
    setDeleting(undefined)
    if (!save(removeCollection(preferences, group.id))) return
    setCurrent('all')
    toast({ title: `${group.name} is deleted`, description: 'Its games are still on your shelf.' })
  })
  usePadButton('touchpad', () => {
    if (onReset || selected === 'recent') return
    cue('enter')
    save(cycleSort(preferences, selected))
  })
  // The focus stays on the tab, but the list does not scroll along by itself.
  const move = (by: -1 | 1) => {
    if (onReset) return
    const next = moveTab(ids, preferences, selected, by)
    cue(next === preferences ? 'edge' : 'move')
    if (!save(next)) return
    const at = orderedTabs(ids, next, true).indexOf(selected)
    list.current?.scrollTo?.({ y: Math.max(0, (at - 3) * PITCH), animated: true })
  }
  usePadButton('l1', () => move(-1))
  usePadButton('r1', () => move(1))
  usePadButton('square', () => {
    if (onReset) return
    cue('enter')
    save(cycleView(preferences, selected))
  })
  usePadButton('triangle', () => {
    if (onReset || selected === 'all') return
    cue('enter')
    save({
      ...preferences,
      hidden: hidden
        ? preferences.hidden.filter((id) => id !== selected)
        : [...preferences.hidden, selected],
    })
  })

  const askName = async (id: ShelfId) => {
    const typed = await askText({
      title: group
        ? 'Name of the collection'
        : `Name of the “${defaultShelfName(id)}” tab (leave empty for the normal name)`,
      initial: shelfName(id, names),
      maxLength: NAME_LENGTH,
    })
    if (typed === null) return
    if (!group) {
      update({ tabNames: renameShelf(settings.tabNames, id, typed) })
      return
    }
    const name = typed.trim()
    if (!name) return
    const taken = (c: { id: string; name: string }) =>
      c.id !== id && c.name.toLowerCase() === name.toLowerCase()
    if (preferences.collections.some(taken)) {
      toast(`You already have a collection called ${name}.`)
      return
    }
    save({
      ...preferences,
      collections: preferences.collections.map((c) => (c.id === id ? { ...c, name } : c)),
    })
  }

  const restore = async () => {
    const cleared = {
      order: defaults.order,
      hidden: [],
      views: {},
      browseView: undefined,
      sorting: {},
    }
    if (!save({ ...preferences, ...cleared })) return
    setReset(false)
    if (await update({ tabNames: {} })) toast('The default tabs are restored.')
  }

  const status =
    deleting === selected
      ? 'Press again to delete this collection. Its games stay on your shelf.'
      : selected === 'all'
        ? 'This tab is always shown.'
        : hidden
          ? 'This tab is hidden from the home screen.'
          : undefined

  return (
    <View className="flex-1 gap-6 px-[96px] pb-[30px] pt-[48px]">
      <View className="gap-2 px-6">
        <Text className="text-3xl font-bold text-white">Customise tabs</Text>
        <Text className="text-base text-ps-text-muted">
          Select a tab to rename it. To add a game to a collection, press Options on the game.
        </Text>
      </View>
      <View className="flex-1 flex-row gap-[96px]">
        <ScrollView
          ref={list}
          className="w-[830px]"
          // Whole rows only, wherever it is scrolled to.
          style={{ height: 9 * PITCH - 8, flexGrow: 0 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {tabs.map((id, i) => (
            <Pressable
              key={id}
              autoFocus={id === selected}
              testID={`edit-tab-${id}`}
              onFocus={() => {
                setReset(false)
                setDeleting(undefined)
                setCurrent(id)
              }}
              onPress={() => askName(id)}
              className="h-[74px] flex-row items-center gap-5 rounded-lg px-6 transition-all duration-150 focus:bg-ps-selection"
            >
              {({ focused }) => (
                <>
                  <Text
                    className={
                      focused
                        ? 'w-[48px] text-sm text-ps-on-selection'
                        : 'w-[48px] text-sm text-ps-text-muted'
                    }
                  >
                    {String(i + 1).padStart(2, '0')}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className={
                      focused ? 'flex-1 text-lg text-ps-on-selection' : 'flex-1 text-lg text-white'
                    }
                  >
                    {shelfName(id, names)}
                  </Text>
                  <Text
                    className={
                      focused ? 'text-sm text-ps-on-selection' : 'text-sm text-ps-text-muted'
                    }
                  >
                    {preferences.hidden.includes(id) ? 'Hidden' : viewFor(preferences, id)}
                  </Text>
                </>
              )}
            </Pressable>
          ))}
          <Pressable
            testID="reset-tabs"
            onFocus={() => setOnReset(true)}
            onBlur={() => {
              setOnReset(false)
              setReset(false)
            }}
            onPress={() => (reset ? void restore() : setReset(true))}
            className="h-[74px] justify-center rounded-lg px-6 focus:bg-ps-selection"
          >
            {({ focused }) => (
              <Text className={focused ? 'text-lg text-ps-on-selection' : 'text-lg text-white/80'}>
                {reset ? 'Press again to restore default tabs' : 'Restore default tabs'}
              </Text>
            )}
          </Pressable>
        </ScrollView>
        {onReset ? (
          <View className="flex-1 gap-4 pt-4">
            <Text className="text-2xl font-bold text-white">Restore default tabs</Text>
            <Text className="text-base text-white/80">
              Every tab goes back to its original name, position, view and sorting, and hidden tabs
              are shown again. Your collections keep their names and games.
            </Text>
          </View>
        ) : (
          <View className="flex-1 gap-6 pt-4">
            <View className="flex-row items-baseline gap-5">
              <Text numberOfLines={1} className="max-w-[560px] text-2xl font-bold text-white">
                {shelfName(selected, names)}
              </Text>
              <Text className="text-base text-white/80">{countOf(examples)}</Text>
            </View>
            <Preview games={examples} layout={layout} empty={emptyText(selected).title} />
            <View className="gap-2">
              <Text className="text-xl font-bold text-white">{layout} view</Text>
              <Text className="text-base text-white/80">{`${viewLines[layout]}.`}</Text>
              <Text className="text-base text-white/80">
                {selected === 'recent'
                  ? 'The game played last comes first.'
                  : `Sorted by ${sorted(sortFor(preferences, selected))}.`}
              </Text>
            </View>
            {status ? <Text className="text-base font-normal text-white">{status}</Text> : null}
          </View>
        )}
      </View>
      <View className="flex-row justify-end">
        <Controls
          items={
            onReset
              ? [
                  { button: 'cross', label: reset ? 'Confirm' : 'Restore' },
                  { button: 'circle', label: 'Back' },
                ]
              : [
                  { button: 'l1', label: 'Move up' },
                  { button: 'r1', label: 'Move down' },
                  { button: 'square', label: 'Change view' },
                  ...(selected === 'recent'
                    ? []
                    : [{ button: 'touchpad' as const, label: 'Sort' }]),
                  { button: 'l2', label: 'New collection' },
                  ...(group
                    ? [{ button: 'r2' as const, label: deleting ? 'Confirm' : 'Delete' }]
                    : []),
                  ...(selected === 'all'
                    ? []
                    : [{ button: 'triangle' as const, label: hidden ? 'Show' : 'Hide' }]),
                  { button: 'cross', label: 'Rename' },
                  { button: 'circle', label: 'Back' },
                ]
          }
        />
      </View>
    </View>
  )
}

/** The name of an order, inside a sentence. */
const sorted = (sort: Sort) =>
  sort === 'Rating'
    ? 'your rating'
    : sortLabels[sort].charAt(0).toLowerCase() + sortLabels[sort].slice(1)

function Preview({ games, layout, empty }: { games: Game[]; layout: Layout; empty: string }) {
  const shelf = isCases(layout)
  const spines = layout === 'Bookshelf'
  const list = layout === 'List'
  const { columns, rows } = dimensions[layout]
  const gap = shelf ? 16 : layout === 'Gallery' ? 12 : 10
  // As many as there are on the home screen, over the width of the panel.
  const width = shelf ? 118 : list ? 36 : Math.floor((730 - (columns - 1) * gap) / columns)
  const count = spines ? 12 : shelf || list ? 5 : columns * rows
  /** The one in focus: in the middle, or pulled out of the row. */
  const big = spines ? 0 : Math.floor((Math.min(count, games.length) - 1) / 2)
  return (
    <View className="h-[400px] justify-center gap-4 overflow-hidden rounded-xl bg-ps-surface px-9">
      {games.length === 0 ? (
        <Text className="text-center text-base text-white/80">{empty}</Text>
      ) : null}
      {list ? (
        games.slice(0, count).map((game) => (
          <View key={game.id} className="flex-row items-center gap-5">
            <Cover game={game} width={width} height={48} />
            <Text numberOfLines={1} className="flex-1 text-sm text-white">
              {game.title}
            </Text>
          </View>
        ))
      ) : (
        <View
          className={cn('flex-row flex-wrap items-end', shelf && !spines && 'justify-center')}
          style={{ gap }}
        >
          {games.slice(0, count).map((game, i) => {
            if (spines && i > 0) {
              return (
                <View
                  key={game.id}
                  className="h-[220px] w-[22px] rounded-sm"
                  style={{ backgroundColor: system(game.system).case.plastic }}
                />
              )
            }
            const w = shelf && i === big ? 192 : width
            const room = { width: w, height: Math.round(w * 1.26) }
            // On a shelf each case takes its own width, so that the gaps between them are alike.
            const place = shelf ? boxSize(game.system, room.width, room.height) : room
            return <Cover key={game.id} game={game} {...place} at="floor" />
          })}
        </View>
      )}
    </View>
  )
}
