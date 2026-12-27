import * as native from '@prosperokit/native/client'
import {
  FlatList,
  type NativeEvent,
  type NativeHandle,
  Pressable,
  type ScrollPayload,
  ScrollView,
  Text,
  View,
} from '@prosperokit/react'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { X } from 'lucide'
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Controls } from '@/components/shelf/controls'
import { setLastPlace, useLocalLibrary } from '@/components/shelf/home'
import { cardHeight, type GridFocus, ResultCard } from '@/components/shelf/result-card'
import { lens, shelfName } from '@/components/shelf/top-bar'
import { toast } from '@/components/ui/toast'
import type { Game, ShelfId } from '@/lib/games'
import { searchGames } from '@/lib/search'
import { isTile, SYSTEM_IDS } from '@/lib/systems'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/search')({ component: SearchPage })

/** Cards beside each other: as many as fit between the edges of the page. */
const COLUMNS = 8
const ROW_GAP = 32
/** Above the first row, for the outline of a card in focus. */
const GRID_TOP = 20
const TEXT_LENGTH = 60

function rowsOf(games: Game[]): Game[][] {
  const rows: Game[][] = []
  for (let i = 0; i < games.length; i += COLUMNS) rows.push(games.slice(i, i + COLUMNS))
  return rows
}

/** Whether a row has a box in it, and not only apps, which are lower. */
const isTall = (row: Game[]) => row.some((game) => !isTile(game.system))
const rowHeight = (row: Game[]) => cardHeight(isTall(row)) + ROW_GAP
/** How far out of sight the focus may be: with the d-pad it is ahead of the list for a moment. */
const LEASH = cardHeight(true) + ROW_GAP

interface ChipProps {
  label: string
  chosen: boolean
  last: boolean
  /** Set to the chosen chip, which is where the focus comes in from above and below. */
  entry: RefObject<NativeHandle | null>
  above: RefObject<NativeHandle | null>
  testID: string
  onPress: () => void
}

function Chip({ label, chosen, last, entry, above, testID, onPress }: ChipProps) {
  const self = useRef<NativeHandle>(null)
  return (
    <Pressable
      ref={(handle) => {
        self.current = handle
        if (chosen) entry.current = handle
      }}
      testID={testID}
      nextFocusUp={above}
      // Without this, Right would go to a card far below.
      nextFocusRight={last ? self : undefined}
      onPress={onPress}
      className={cn(
        'h-[56px] shrink-0 items-center justify-center rounded-full px-7 transition-all duration-150 focus:bg-ps-selection',
        chosen ? 'border-2 border-white/60' : 'bg-transparent',
      )}
    >
      {({ focused }) => (
        <Text
          className={cn(
            'text-base',
            chosen ? 'font-bold text-ps-text' : 'text-ps-text-muted',
            focused && 'text-ps-on-selection',
          )}
        >
          {label}
        </Text>
      )}
    </Pressable>
  )
}

function Notice({ title, advice }: { title: string; advice?: string }) {
  return (
    <View testID="notice" className="flex-1 items-center justify-center gap-4 px-[96px]">
      <Text numberOfLines={1} className="text-2xl font-light text-ps-text">
        {title}
      </Text>
      {advice ? <Text className="text-lg text-ps-text-muted">{advice}</Text> : null}
    </View>
  )
}

function SearchPage() {
  const router = useRouter()
  const { games, ready, settings } = useLocalLibrary()
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<ShelfId>('all')
  const field = useRef<NativeHandle>(null)
  const eraser = useRef<NativeHandle>(null)
  const entry = useRef<NativeHandle>(null)

  const found = useMemo(() => searchGames(games, text), [games, text])
  const shelves = useMemo<ShelfId[]>(() => {
    const used = new Set(found.map((g) => g.system))
    return ['all', ...SYSTEM_IDS.filter((id) => used.has(id))]
  }, [found])
  // Another text may have nothing on the system chosen before.
  const chosen = shelves.includes(filter) ? filter : 'all'
  const shown = useMemo(
    () => (chosen === 'all' ? found : found.filter((g) => g.system === chosen)),
    [found, chosen],
  )
  const rows = useMemo(() => rowsOf(shown), [shown])

  const [grid] = useState<GridFocus>(() => ({ row: 0, leads: new Map() }))
  /**
   * The right stick moves the list and leaves the focus where it was. A card far from
   * the screen is not drawn any more, and the focus would jump to the search field. So
   * it is brought along before that, to the first row that is whole on the screen.
   */
  const follow = ({ nativeEvent: { y, viewportH } }: NativeEvent<ScrollPayload>) => {
    let top = GRID_TOP
    const tops = rows.map((row) => {
      const at = top
      top += rowHeight(row)
      return at
    })
    const at = tops[grid.row] ?? y
    if (at + rowHeight(rows[grid.row] ?? []) > y - LEASH && at < y + viewportH + LEASH) return
    grid.leads.get(tops.findIndex((t) => t >= y))?.focus()
  }

  const ask = useCallback(async (initial: string) => {
    try {
      const typed = await native.ime.open({
        title: 'Search your games',
        initial,
        maxLength: TEXT_LENGTH,
      })
      if (typed === null) return
      setText(typed.trim())
      setFilter('all')
    } catch (e) {
      toast({
        title: 'No keyboard',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      })
    }
  }, [])
  // Whoever opens this page wants to type.
  useEffect(() => {
    void ask('')
  }, [ask])

  const clear = () => {
    // This button goes away, so the focus is moved to what stays.
    field.current?.focus()
    setText('')
    setFilter('all')
  }

  const choose = useCallback(
    (game: Game) => {
      setLastPlace({ shelf: 'all', game: game.id })
      // Going back rather than on, so that Back on the shelf does not return here.
      if (router.history.canGoBack()) router.history.back()
      else void router.navigate({ to: '/', replace: true })
    },
    [router],
  )

  return (
    <View className="flex-1 pt-[56px]">
      <View className="flex-row items-center gap-5 px-[96px]">
        <Pressable
          ref={field}
          testID="search-field"
          autoFocus
          // Chips can be out of sight on either side, and are not beside this.
          nextFocusLeft={field}
          nextFocusRight={text ? eraser : field}
          nextFocusDown={entry}
          onPress={() => void ask(text)}
          className="h-[96px] flex-1 flex-row items-center gap-6 rounded-full bg-ps-surface px-9 transition-all duration-150 focus:bg-ps-surface-strong focus:ring-[3px] focus:ring-ps-focus focus:ring-offset-4"
        >
          <UiIcon icon={lens} size={44} strokeWidth={1.75} color={colors.text} />
          <Text
            testID="search-text"
            numberOfLines={1}
            className={cn(
              'flex-1 text-2xl font-light',
              text ? 'text-ps-text' : 'text-ps-text-muted',
            )}
          >
            {text || 'Search your games'}
          </Text>
        </Pressable>
        {text ? (
          <Pressable
            ref={eraser}
            testID="search-clear"
            nextFocusRight={eraser}
            nextFocusDown={entry}
            onPress={clear}
            className="h-[96px] w-[96px] items-center justify-center rounded-full bg-ps-surface transition-all duration-150 focus:bg-ps-selection"
          >
            {({ focused }) => (
              <UiIcon
                icon={X}
                size={40}
                strokeWidth={1.75}
                color={focused ? colors.onSelection : colors.text}
              />
            )}
          </Pressable>
        ) : null}
      </View>

      {shown.length > 0 ? (
        <>
          <ScrollView
            horizontal
            className="mt-[28px] h-[56px] shrink-0"
            contentContainerStyle={{ paddingHorizontal: 96, gap: 8 }}
          >
            {shelves.map((id, i) => (
              <Chip
                key={id}
                testID={`chip-${id}`}
                label={shelfName(id, settings.tabNames)}
                chosen={id === chosen}
                last={i === shelves.length - 1}
                entry={entry}
                above={field}
                onPress={() => setFilter(id)}
              />
            ))}
          </ScrollView>
          <View className="mt-[28px] flex-row items-baseline gap-4 px-[96px]">
            <Text testID="search-heading" className="text-xl font-light text-ps-text">
              {text ? 'Results' : shelfName(chosen, settings.tabNames)}
            </Text>
            <Text className="text-lg text-ps-text-muted">{String(shown.length)}</Text>
          </View>
          {/* A new list for each search, so that it starts at the top. Only the rows near
              the screen are drawn, as a card costs the console far more than a desktop. */}
          <FlatList
            key={`${chosen} ${text}`}
            testID="search-results"
            className="flex-1"
            data={rows}
            keyExtractor={(row) => row[0]?.id ?? ''}
            // Only the length is read; the list adds them up itself.
            getItemLayout={(_, index) => ({ length: rowHeight(rows[index] ?? []), offset: 0 })}
            initialNumToRender={3}
            windowSize={3}
            onScroll={follow}
            contentContainerStyle={{
              paddingHorizontal: 96,
              paddingTop: GRID_TOP,
              paddingBottom: 16,
            }}
            renderItem={({ item: row, index }) => (
              <View className="flex-row gap-8" style={{ height: rowHeight(row) }}>
                {row.map((game, i) => (
                  <ResultCard
                    key={game.id}
                    game={game}
                    grid={grid}
                    row={index}
                    tall={isTall(row)}
                    above={index === 0 ? entry : undefined}
                    first={i === 0}
                    last={i === row.length - 1}
                    onChoose={choose}
                  />
                ))}
              </View>
            )}
          />
        </>
      ) : !ready ? (
        <Notice title="Looking for your games…" />
      ) : text ? (
        <Notice
          title={`Nothing found for “${text}”`}
          advice="Try fewer letters, one word of the title, or a system such as PS4 or Switch."
        />
      ) : (
        <Notice
          title="No games yet"
          advice="Install a game, or add some to games.json, and it can be found here."
        />
      )}
      <View className="h-[80px] flex-row items-center justify-end px-[96px]">
        <Controls
          items={[
            { button: 'cross', label: 'Select' },
            { button: 'circle', label: 'Back' },
          ]}
        />
      </View>
    </View>
  )
}
