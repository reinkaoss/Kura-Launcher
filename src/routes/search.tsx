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
import {
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Controls } from '@/components/shelf/controls'
import { lens } from '@/components/shelf/dock'
import { setLastPlace, useLocalLibrary } from '@/components/shelf/home'
import { askText } from '@/components/shelf/keyboard'
import { countOf, emptyText } from '@/components/shelf/layout'
import { ScrollBar, scrolled } from '@/components/shelf/library-view'
import { Notice } from '@/components/shelf/notice'
import { CARD_HEIGHT, type GridFocus, ResultCard } from '@/components/shelf/result-card'
import { shelfName } from '@/components/shelf/top-bar'
import type { Game, ShelfId } from '@/lib/games'
import { searchGames } from '@/lib/search'
import { isTile, SYSTEM_IDS } from '@/lib/systems'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/search')({ component: SearchPage })

/** Cards beside each other: as many as fit between the edges of the page. */
const COLUMNS = 8
/** How many rows are on the screen at once. */
const ROWS = 2
const ROW_GAP = 24
/** From one row to the next. */
const ROW = CARD_HEIGHT + ROW_GAP
/** Above the first row, for a card that comes forward. After scrolling it is as much. */
const GRID_TOP = 16
const TEXT_LENGTH = 60

function rowsOf(games: Game[]): Game[][] {
  const rows: Game[][] = []
  for (let i = 0; i < games.length; i += COLUMNS) rows.push(games.slice(i, i + COLUMNS))
  return rows
}

/** Whether a row has a box in it, and not only apps, which are lower. */
const isTall = (row: Game[]) => row.some((game) => !isTile(game.system))
/** How far out of sight the focus may be: with the d-pad it is ahead of the list for a moment. */
const LEASH = ROW

interface ChipProps {
  label: string
  chosen: boolean
  last: boolean
  /** Set to the chosen chip, which is where the focus comes in from above and below. */
  entry: RefObject<NativeHandle | null>
  above: RefObject<NativeHandle | null>
  testID: string
  onFocus: () => void
  onPress: () => void
}

function Chip({ label, chosen, last, entry, above, testID, onFocus, onPress }: ChipProps) {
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
      onFocus={onFocus}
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

/**
 * Where the rows on the screen are among all of them. `move` is told of every step of the
 * list, and only this is drawn again for it: the cards cost the console too much.
 */
function Position({ move, rows }: { move: Ref<(at: number) => void>; rows: number }) {
  const [at, setAt] = useState(0)
  useImperativeHandle(move, () => setAt, [])
  if (rows <= ROWS) return null
  return (
    // At the same place as in the views of the home screen.
    <View className="absolute right-[56px]" style={{ top: GRID_TOP }}>
      <ScrollBar height={ROWS * ROW - ROW_GAP} at={at} shown={ROWS / rows} />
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
  /** Whether one of the cards has the focus, and not something above them. */
  const [among, setAmong] = useState(false)
  const onCard = useCallback(() => setAmong(true), [])
  const onOther = () => setAmong(false)
  const moveBar = useRef<(at: number) => void>(null)
  /**
   * The right stick moves the list and leaves the focus where it was. A card far from
   * the screen is not drawn any more, and the focus would jump to the search field. So
   * it is brought along before that, to the first row that is whole on the screen.
   */
  const follow = ({ nativeEvent }: NativeEvent<ScrollPayload>) => {
    moveBar.current?.(scrolled(nativeEvent))
    const { y, viewportH } = nativeEvent
    const at = GRID_TOP + grid.row * ROW
    if (at + ROW > y - LEASH && at < y + viewportH + LEASH) return
    grid.leads.get(Math.ceil((y - GRID_TOP) / ROW))?.focus()
  }

  const ask = useCallback(async (initial: string) => {
    const typed = await askText({ title: 'Search your games', initial, maxLength: TEXT_LENGTH })
    if (typed === null) return
    setText(typed.trim())
    setFilter('all')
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
    <View className="flex-1 pt-[44px]">
      <View className="flex-row items-center gap-5 px-[96px]">
        <Pressable
          ref={field}
          testID="search-field"
          autoFocus
          // Chips can be out of sight on either side, and are not beside this.
          nextFocusLeft={field}
          nextFocusRight={text ? eraser : field}
          nextFocusDown={entry}
          onFocus={onOther}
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
          {shown.length ? (
            <Text testID="search-count" className="text-lg text-ps-text-muted">
              {countOf(shown)}
            </Text>
          ) : null}
        </Pressable>
        {text ? (
          <Pressable
            ref={eraser}
            testID="search-clear"
            nextFocusRight={eraser}
            nextFocusDown={entry}
            onFocus={onOther}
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
                onFocus={onOther}
                onPress={() => setFilter(id)}
              />
            ))}
          </ScrollView>
          {/* A new list for each search, so that it starts at the top. Only the rows near
              the screen are drawn, as a card costs the console far more than a desktop. */}
          <View className="mt-3 flex-1">
            <FlatList
              key={`${chosen} ${text}`}
              testID="search-results"
              className="flex-1"
              data={rows}
              keyExtractor={(row) => row[0]?.id ?? ''}
              // Only the length is read; the list adds them up itself.
              getItemLayout={() => ({ length: ROW, offset: 0 })}
              initialNumToRender={3}
              windowSize={3}
              onScroll={follow}
              contentContainerStyle={{
                paddingHorizontal: 96,
                paddingTop: GRID_TOP,
                paddingBottom: 16,
              }}
              renderItem={({ item: row, index }) => (
                <View className="flex-row gap-8" style={{ height: ROW }}>
                  {row.map((game, i) => (
                    <ResultCard
                      key={game.id}
                      game={game}
                      grid={grid}
                      among={among}
                      row={index}
                      tall={isTall(row)}
                      above={index === 0 ? entry : undefined}
                      first={i === 0}
                      last={i === row.length - 1}
                      onFocus={onCard}
                      onChoose={choose}
                    />
                  ))}
                </View>
              )}
            />
            <Position key={`bar ${chosen} ${text}`} move={moveBar} rows={rows.length} />
          </View>
        </>
      ) : !ready ? (
        <Notice title="Looking for your games…" />
      ) : text ? (
        <Notice
          title={`Nothing found for “${text}”`}
          advice="Try fewer letters, one word of the title, or a console such as PS4 or Switch."
        />
      ) : (
        <Notice {...emptyText('all')} />
      )}
      <View className="h-[96px] flex-row items-center justify-end px-[96px]">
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
