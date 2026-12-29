import { type ScrollPayload, Text, View } from '@prosperokit/react'
import type { ReactNode } from 'react'
import { SystemBadge } from '@/components/shelf/system-badge'
import type { Game } from '@/lib/games'
import { cn } from '@/lib/utils'
import { boxSize, Cover, stance, standing } from './cover'
import { gridCell, type Spacing } from './density'
import { Figures } from './figures'
import { type CaseView, dimensions, type Layout, windowStart } from './layout'
import { Lines } from './lines'

/** The room for the games, between the tabs and what is said about the one in focus. */
const PAGE = 710
const ROW = { height: 90, gap: 8 }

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
  spacing,
  reduced,
  games,
  showStats,
  description,
  index,
  layout,
  focused,
  absent,
}: {
  games: Game[]
  reduced: boolean
  spacing: Spacing
  showStats: boolean
  description: boolean
  index: number
  layout: Exclude<Layout, CaseView | 'Orbit'>
  focused: boolean
  /** Whether games that are not installed say so: on a computer none of them is. */
  absent: boolean
}) {
  const game = games[index]
  if (!game) return null
  const { columns, rows } = dimensions[layout]
  const sparse = layout !== 'List' && games.length < columns
  const cell = layout === 'List' ? undefined : gridCell(layout, games.length, columns, spacing)
  const start = windowStart(layout, index, games.length)
  const visible = games.slice(start, start + columns * rows)
  const all = Math.ceil(games.length / columns)
  const bar = (height: number) =>
    all > rows ? (
      <ScrollBar height={height} at={start / columns / (all - rows)} shown={rows / all} />
    ) : null
  return (
    <View className="px-[96px] pt-[50px]">
      {layout === 'List' ? (
        <View className="flex-row">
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
                  <View className="w-[128px] items-center">
                    <SystemBadge id={item.system} small />
                  </View>
                </View>
              )
            })}
          </View>
          <View className="w-[60px] items-center">
            {bar(rows * (ROW.height + ROW.gap) - ROW.gap)}
          </View>
          <View className="flex-1 gap-[30px] pl-[60px]">
            <Cover game={game} width={560} height={400} at="base" raised />
            {description ? (
              // Three lines high for every game, so that the figures below stay where they are.
              <View className="h-[105px]">
                <Lines width={560} size={25} most={3} className="font-medium text-white/85">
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
  cell: ReturnType<typeof gridCell>
  sparse: boolean
  /** The room for a cover, the same in every row of the tab. */
  height: number
  columns: number
  layout: 'Gallery' | 'Compact'
  current: Game
  focused: boolean
  bar: (height: number) => ReactNode
}) {
  const { width, across, down } = cell
  const rows = dimensions[layout].rows
  return (
    <View
      className={cn(sparse && 'items-center justify-center')}
      style={sparse ? { height: PAGE } : undefined}
    >
      <View style={{ gap: down }}>
        {Array.from({ length: Math.ceil(games.length / columns) }, (_, i) => (
          <View key={games[i * columns]?.id} className="flex-row" style={{ gap: across }}>
            {games.slice(i * columns, (i + 1) * columns).map((item) => {
              const active = item.id === current.id
              return (
                <View
                  key={item.id}
                  className={stance(standing(active, focused), reduced)}
                  style={{ width }}
                >
                  <Cover
                    game={item}
                    width={width}
                    height={height}
                    at="floor"
                    raised={active && focused}
                  />
                </View>
              )
            })}
          </View>
        ))}
      </View>
      <View className="absolute right-[-40px] top-0">{bar(rows * (height + down) - down)}</View>
    </View>
  )
}
