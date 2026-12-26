import * as native from '@prosperokit/native/client'
import { Pressable, ScrollView, Text, usePadButton, View } from '@prosperokit/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Controls } from '@/components/shelf/controls'
import {
  cycleSort,
  cycleView,
  defaults,
  dimensions,
  gamesForTab,
  type Layout,
  moveTab,
  orderedTabs,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { Cover } from '@/components/shelf/library-view'
import { defaultShelfName, NAME_LENGTH, renameShelf, shelfName } from '@/components/shelf/top-bar'
import { toast } from '@/components/ui/toast'
import { type Game, type ShelfId, shelvesOf } from '@/lib/games'
import { useLibrary } from '@/lib/library'
import { lastPlace } from '@/lib/place'

export const Route = createFileRoute('/tabs')({ component: TabsPage })

function TabsPage() {
  const { games, settings, update } = useLibrary()
  const names = settings.tabNames
  const { preferences, save } = useLayout()
  const ids = shelvesOf(games)
  const tabs = orderedTabs(ids, preferences, true)
  const [current, setCurrent] = useState<ShelfId>(() => lastPlace()?.shelf ?? 'all')
  const selected = tabs.includes(current) ? current : 'all'
  const hidden = preferences.hidden.includes(selected)
  const layout = preferences.views[selected] ?? 'Shelf'
  const examples = gamesForTab(games, selected, preferences)
  const [onReset, setOnReset] = useState(false)
  const [reset, setReset] = useState(false)
  usePadButton('options', () => !onReset && save(cycleSort(preferences, selected)))
  usePadButton('l1', () => !onReset && save(moveTab(ids, preferences, selected, -1)))
  usePadButton('r1', () => !onReset && save(moveTab(ids, preferences, selected, 1)))
  usePadButton('square', () => !onReset && save(cycleView(preferences, selected)))
  usePadButton('triangle', () => {
    if (onReset || selected === 'all') return
    save({
      ...preferences,
      hidden: hidden
        ? preferences.hidden.filter((id) => id !== selected)
        : [...preferences.hidden, selected],
    })
  })

  const askName = async (id: ShelfId) => {
    try {
      const typed = await native.ime.open({
        title: `Name of the “${defaultShelfName(id)}” tab (leave empty for the normal name)`,
        initial: shelfName(id, names),
        maxLength: NAME_LENGTH,
      })
      if (typed !== null) update({ tabNames: renameShelf(names, id, typed) })
    } catch (e) {
      toast({
        title: 'No keyboard',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      })
    }
  }

  return (
    <View className="flex-1 gap-8 px-[96px] py-[56px]">
      <View className="gap-2">
        <Text className="text-3xl font-light text-white">Customise tabs</Text>
        <Text className="text-base text-ps-text-muted">
          Choose a view for each tab. Hiding a tab keeps its games in your library.
        </Text>
      </View>
      <View className="flex-1 flex-row gap-[96px]">
        <ScrollView className="w-[830px]" contentContainerStyle={{ gap: 8, paddingBottom: 24 }}>
          {tabs.map((id, i) => (
            <Pressable
              key={id}
              autoFocus={id === selected}
              testID={`edit-tab-${id}`}
              onFocus={() => {
                setReset(false)
                setCurrent(id)
              }}
              onPress={() => askName(id)}
              className="h-[84px] flex-row items-center gap-5 rounded-lg px-6 transition-all duration-150 focus:bg-ps-selection"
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
                    {preferences.hidden.includes(id)
                      ? 'Hidden'
                      : (preferences.views[id] ?? 'Shelf')}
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
            onPress={() => {
              if (!reset) {
                setReset(true)
                return
              }
              save({ ...defaults, pinned: preferences.pinned })
              void update({ tabNames: {} })
              setReset(false)
              toast('Tab names, order, visibility, sorting and views restored.')
            }}
            className="h-[76px] justify-center rounded-lg px-6 focus:bg-ps-selection"
          >
            {({ focused }) => (
              <Text
                className={
                  focused ? 'text-base text-ps-on-selection' : 'text-base text-ps-text-muted'
                }
              >
                {reset ? 'Press again to restore all tab defaults' : 'Restore default tabs'}
              </Text>
            )}
          </Pressable>
        </ScrollView>
        <View className="flex-1 gap-6 pt-4">
          <Text numberOfLines={1} className="text-xl font-light text-white">
            {shelfName(selected, names)} · {examples.length}
            {names[selected] ? `   (${defaultShelfName(selected)})` : ''}
          </Text>
          <Preview games={examples} layout={layout} />
          <Text className="text-2xl font-light text-white">
            {layout} · {preferences.sorting[selected] ?? 'Default'} order
          </Text>
          <Text className="text-base text-ps-text-muted">{descriptions[layout]}</Text>
          <Text className="text-sm text-ps-text-muted">
            {selected === 'all'
              ? 'This tab is always visible.'
              : hidden
                ? 'Hidden from the home screen.'
                : 'Visible on the home screen.'}
          </Text>
        </View>
      </View>
      <View className="flex-row justify-end">
        <Controls
          items={
            onReset
              ? [
                  { button: 'cross', label: reset ? 'Confirm' : 'Restore defaults' },
                  { button: 'circle', label: 'Back' },
                ]
              : [
                  { button: 'l1', label: 'Move left' },
                  { button: 'r1', label: 'Move right' },
                  { button: 'square', label: 'Change view' },
                  { button: 'options', label: 'Sort' },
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

const descriptions: Record<Layout, string> = {
  Shelf: 'Browse one row of cases over the artwork for the selected game.',
  Gallery: 'Six large covers per row, with titles underneath.',
  Compact: 'Ten covers per row. See up to 30 games at once.',
  List: 'Scroll through titles with cover art and play history alongside.',
}

function Preview({ games, layout }: { games: Game[]; layout: Layout }) {
  const shelf = layout === 'Shelf'
  const list = layout === 'List'
  const { columns, rows } = dimensions[layout]
  const width = shelf ? 120 : list ? 36 : layout === 'Gallery' ? 102 : 57
  const count = shelf ? 4 : list ? 5 : columns * rows
  return (
    <View className="h-[400px] justify-center gap-4 overflow-hidden rounded-xl bg-ps-surface px-9">
      {games.length === 0 ? (
        <Text className="text-base text-ps-text-muted">No games on this tab yet.</Text>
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
        <View className="flex-row flex-wrap items-end gap-4">
          {games.slice(0, count).map((game, i) => {
            const w = shelf && i === 0 ? 192 : width
            return (
              <Cover
                key={game.id}
                game={game}
                width={w}
                height={Math.round(w * 1.31)}
                active={i === 0}
              />
            )
          })}
        </View>
      )}
    </View>
  )
}
