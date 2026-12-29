import { Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { system } from '@/lib/systems'
import { cn } from '@/lib/utils'
import { boxSize, Cover } from './cover'
import { FlatDisc, Spine } from './flat-shelf'
import { dimensions, type Layout } from './layout'
import { Lines } from './lines'
import { Orbit } from './orbit'

/** The room for it, and what is free between its sides. */
const HEIGHT = 400
const INSIDE = 730
/** Pixels a millimetre of a bookshelf, and of a case with its disc. */
const SCALE = 1.36
/** Millimetres: a higher box is shown smaller, as on the home screen. */
const HIGHEST = 176
/** A spine that is as narrow as it should be has no room for letters. */
const SPINE = 36

/** What a tab looks like in a view, with its first games. */
export function ViewPreview({
  games,
  layout,
  empty,
}: {
  games: Game[]
  layout: Layout
  /** Said when the tab has none. */
  empty: string
}) {
  return (
    <View
      testID="view-preview"
      className="justify-center overflow-hidden rounded-xl bg-ps-surface px-9"
      style={{ height: HEIGHT }}
    >
      {games.length === 0 ? (
        <Text className="text-center text-base text-white/80">{empty}</Text>
      ) : layout === 'Orbit' ? (
        <Orbit games={games} index={0} mini reduced aside={false} pictures={false} />
      ) : layout === 'Bookshelf' ? (
        <Shelf games={games} />
      ) : layout === 'Disc' ? (
        <Alone games={games} />
      ) : layout === 'List' ? (
        <View className="gap-4">
          {games.slice(0, 5).map((game) => (
            <View key={game.id} className="flex-row items-center gap-5">
              <Cover game={game} width={36} height={48} />
              <Text numberOfLines={1} className="flex-1 text-sm text-white">
                {game.title}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Covers games={games} layout={layout} />
      )}
    </View>
  )
}

function caseSize(game: Game) {
  const { w, h, d } = system(game.system).case
  const scale = SCALE * Math.min(1, HIGHEST / h)
  return {
    width: Math.round(w * scale),
    height: Math.round(h * scale),
    spine: Math.max(SPINE, Math.round(d * scale)),
    scale,
  }
}

/** The first one shows its front, and the others stand beside it with their spines. */
function Shelf({ games }: { games: Game[] }) {
  const gap = 6
  let room = INSIDE
  const shown = games.filter((game, i) => {
    room -= (i ? caseSize(game).spine : caseSize(game).width) + gap
    return room >= -gap
  })
  return (
    <View className="flex-row items-end" style={{ gap }}>
      {shown.map((game, i) => {
        const { width, height, spine } = caseSize(game)
        return i ? (
          <Spine key={game.id} game={game} width={spine} height={height} rim={2} />
        ) : (
          <Cover key={game.id} game={game} width={width} height={height} />
        )
      })}
    </View>
  )
}

/** One case with its disc, and the row of covers below it. */
function Alone({ games }: { games: Game[] }) {
  const game = games[0]
  if (!game) return null
  const { width, height, scale } = caseSize(game)
  return (
    <View className="gap-6">
      <View className="flex-row" style={{ height }}>
        <FlatDisc game={game} focus left={0} top={0} width={width} height={height} scale={scale} />
        <Cover game={game} width={width} height={height} />
        <View className="justify-center gap-2" style={{ marginLeft: 100 }}>
          <Lines width={INSIDE - width - 100} size={30} bold className="text-white">
            {game.title}
          </Lines>
          <Text className="text-sm text-white/80">{system(game.system).short}</Text>
        </View>
      </View>
      <View className="flex-row items-end gap-3">
        {games.slice(0, 10).map((item, i) => (
          <View key={item.id} className={i ? 'opacity-65' : undefined}>
            <Cover game={item} width={60} height={76} at="floor" />
          </View>
        ))}
      </View>
    </View>
  )
}

/** The big case with the next ones beside it, or as many covers as a page has. */
function Covers({ games, layout }: { games: Game[]; layout: 'Showcase' | 'Gallery' | 'Compact' }) {
  const cases = layout === 'Showcase'
  const { columns, rows } = dimensions[layout]
  const gap = cases ? 16 : layout === 'Gallery' ? 12 : 10
  const width = cases ? 118 : Math.floor((INSIDE - (columns - 1) * gap) / columns)
  const count = cases ? 5 : columns * rows
  const middle = Math.floor((Math.min(count, games.length) - 1) / 2)
  return (
    <View className={cn('flex-row flex-wrap items-end', cases && 'justify-center')} style={{ gap }}>
      {games.slice(0, count).map((game, i) => {
        const wide = cases && i === middle ? 192 : width
        const room = { width: wide, height: Math.round(wide * 1.26) }
        // Beside each other each case takes its own width, so that the gaps are alike.
        const place = cases ? boxSize(game.system, room.width, room.height) : room
        return <Cover key={game.id} game={game} {...place} at="floor" />
      })}
    </View>
  )
}
