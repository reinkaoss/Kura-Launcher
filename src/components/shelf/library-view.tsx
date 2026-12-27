import { type ScrollPayload, Text, View } from '@prosperokit/react'
import type { ReactNode } from 'react'
import { SystemBadge } from '@/components/shelf/system-badge'
import type { Game } from '@/lib/games'
import { cn } from '@/lib/utils'
import { boxSize, Cover, CoverTitle, stance, standing } from './cover'
import { Figures } from './figures'
import { FocusMark } from './focus-mark'
import { dimensions, type Layout, windowStart } from './layout'
import { Lines } from './lines'

/** What a cover may take, and what is between two of them: across they fill the page. */
const CELLS = {
  Gallery: { width: 230, height: 290, across: 19, down: 28 },
  Compact: { width: 156, height: 197, across: 18, down: 36 },
}
/** The height of a cover's title, and what is above it. */
const TITLE = 48 + 14
const ROW = { height: 96, gap: 8 }

/** As high as the highest box on the tab, so that a tab with only low ones has no holes. */
function cellHeight({ width, height }: { width: number; height: number }, games: Game[]) {
  return Math.max(...games.map((game) => boxSize(game.system, width, height).height))
}

/** How far a list is scrolled, from 0 to 1. */
export const scrolled = ({ y, contentH, viewportH }: ScrollPayload) =>
  y / Math.max(1, contentH - viewportH)

/** Where the rows on the screen are among all of them: `at` from 0 to 1, and which part is `shown`. */
export function ScrollBar({ height, at, shown }: { height: number; at: number; shown: number }) {
  const thumb = Math.max(48, Math.round(height * shown))
  return (
    <View className="w-[4px] rounded-full bg-white/20" style={{ height }}>
      <View
        className="absolute w-[4px] rounded-full bg-white"
        style={{ top: Math.round((height - thumb) * at), height: thumb }}
      />
    </View>
  )
}

export function LibraryView({
  reduced,
  games,
  showStats,
  description,
  index,
  layout,
  focused,
  note,
  absent,
}: {
  games: Game[]
  reduced: boolean
  showStats: boolean
  description: boolean
  index: number
  layout: Exclude<Layout, 'Shelf'>
  focused: boolean
  /** What there is to say of the game in focus, such as that it is not installed. */
  note: string
  /** Whether games that are not installed say so: on a computer none of them is. */
  absent: boolean
}) {
  const game = games[index]
  if (!game) return null
  const { columns, rows } = dimensions[layout]
  const sparse = layout !== 'List' && games.length < columns
  const cell =
    layout === 'List'
      ? undefined
      : sparse
        ? {
            width: Math.min(
              layout === 'Gallery' ? 780 : 580,
              Math.floor((1728 + 32) / games.length) - 32,
            ),
            height: layout === 'Gallery' ? 540 : 420,
            across: 32,
            down: 0,
          }
        : CELLS[layout]
  const start = windowStart(layout, index, games.length)
  const visible = games.slice(start, start + columns * rows)
  const all = Math.ceil(games.length / columns)
  const bar = (height: number) =>
    all > rows ? (
      <ScrollBar height={height} at={start / columns / (all - rows)} shown={rows / all} />
    ) : null
  return (
    <View className="flex-1 px-[96px] pt-3">
      {/* At the right: sorting and filtering has the left. */}
      <View className="h-[88px] flex-row items-center justify-end gap-5">
        {note ? <Text className="text-base text-white/80">{note}</Text> : null}
        <SystemBadge id={game.system} />
        <Text numberOfLines={1} className="max-w-[900px] text-2xl font-light text-white">
          {game.title}
        </Text>
        <Text className="ml-3 text-base text-white/80">
          {index + 1} / {games.length}
        </Text>
      </View>
      {layout === 'List' ? (
        <View className="flex-1 flex-row pt-5">
          <View className="w-[950px]" style={{ gap: ROW.gap }}>
            {visible.map((item, i) => {
              const selected = start + i === index && focused
              const ink = selected ? 'text-ps-on-selection' : 'text-white'
              return (
                <View
                  key={item.id}
                  className={cn(
                    'flex-row items-center gap-6 rounded-lg px-5',
                    selected ? 'bg-white' : 'bg-ps-surface',
                  )}
                  style={{ height: ROW.height }}
                >
                  <Cover game={item} width={58} height={76} />
                  <Text numberOfLines={1} className={cn('flex-1 text-lg', ink)}>
                    {item.title}
                  </Text>
                  {absent && !item.installed ? (
                    <Text className={cn('text-sm', selected ? ink : 'text-white/70')}>
                      Not installed
                    </Text>
                  ) : null}
                  <View className="w-[112px] items-center">
                    <SystemBadge id={item.system} small />
                  </View>
                </View>
              )
            })}
          </View>
          <View className="w-[60px] items-center">
            {bar(rows * (ROW.height + ROW.gap) - ROW.gap)}
          </View>
          <View className="flex-1 items-center gap-6">
            <Cover game={game} width={400} height={500} at="floor" raised />
            {description ? (
              // Two lines high for every game, so that the figures below stay where they are.
              <View className="h-[64px]">
                <Lines width={640} size={24} className="text-center text-white">
                  {game.about}
                </Lines>
              </View>
            ) : null}
            {showStats ? <Figures game={game} /> : null}
          </View>
        </View>
      ) : cell ? (
        <Grid
          reduced={reduced}
          games={visible}
          cell={cell}
          sparse={sparse}
          height={cellHeight(cell, games)}
          columns={columns}
          layout={layout}
          current={game}
          focused={focused}
          bar={bar}
        />
      ) : null}
    </View>
  )
}

function Grid({
  reduced,
  cell,
  sparse,
  games,
  height,
  columns,
  layout,
  current,
  focused,
  bar,
}: {
  games: Game[]
  reduced: boolean
  cell: typeof CELLS.Gallery
  sparse: boolean
  /** The room for a cover, the same in every row of the tab. */
  height: number
  columns: number
  layout: keyof typeof CELLS
  current: Game
  focused: boolean
  bar: (height: number) => ReactNode
}) {
  const { width, across, down } = cell
  const titled = layout === 'Gallery'
  const row = height + (titled ? TITLE : 0)
  const rows = dimensions[layout].rows
  return (
    <View className={cn('flex-1 pt-5', sparse && 'items-center justify-center')}>
      <View style={{ gap: down }}>
        {Array.from({ length: Math.ceil(games.length / columns) }, (_, i) => (
          <View key={games[i * columns]?.id} className="flex-row" style={{ gap: across }}>
            {games.slice(i * columns, (i + 1) * columns).map((item) => {
              const active = item.id === current.id
              return (
                <View
                  key={item.id}
                  className={stance(standing(active, focused), reduced)}
                  style={{ width, gap: 14 }}
                >
                  <Cover
                    game={item}
                    width={width}
                    height={height}
                    at="floor"
                    raised={active && focused}
                  />
                  {active && focused ? (
                    <FocusMark
                      center={width / 2}
                      top={height + 1}
                      width={Math.min(156, Math.round(width * 0.55))}
                    />
                  ) : null}
                  {titled ? <CoverTitle width={width}>{item.title}</CoverTitle> : null}
                </View>
              )
            })}
          </View>
        ))}
      </View>
      <View className="absolute right-[-40px] top-5">{bar(rows * (row + down) - down)}</View>
    </View>
  )
}
