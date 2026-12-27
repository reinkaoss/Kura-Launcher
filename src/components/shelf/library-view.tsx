import { Image, Text, View } from '@prosperokit/react'
import { useState } from 'react'
import type { Game } from '@/lib/games'
import { isTile, system } from '@/lib/systems'
import { Figures } from './figures'
import { dimensions, type Layout, windowStart } from './layout'
import { Printed, SelectionMark } from './result-card'

const broken = new Set<string>()
export function Cover({
  game,
  width,
  height,
  active = false,
}: {
  game: Game
  width: number
  height: number
  active?: boolean
}) {
  const [, redraw] = useState(0)
  const source = game.cover
  return (
    <View style={{ width, height }}>
      <View className="overflow-hidden rounded-lg bg-ps-surface" style={{ width, height }}>
        {source && !broken.has(source) ? (
          <Image
            key={source}
            source={source}
            style={{ width, height }}
            resizeMode={isTile(game.system) ? 'contain' : 'cover'}
            onError={() => {
              broken.add(source)
              redraw((n) => n + 1)
            }}
          />
        ) : (
          <Printed game={game} />
        )}
      </View>
      {active ? <SelectionMark /> : null}
    </View>
  )
}

export function LibraryView({
  games,
  showStats,
  description,
  index,
  layout,
  focused,
}: {
  games: Game[]
  showStats: boolean
  description: boolean
  index: number
  layout: Layout
  focused: boolean
}) {
  const game = games[index]
  if (!game) return null
  const { columns, rows } = dimensions[layout]
  const start = windowStart(layout, index, games.length)
  const compact = layout === 'Compact'
  const list = layout === 'List'
  const width = compact ? 150 : 238
  const gap = compact ? 25 : 60
  const visible = games.slice(start, start + columns * rows)
  return (
    <View className="flex-1 px-[96px] pt-3">
      <View className="h-[88px] flex-row items-center gap-5">
        <View className="rounded-md bg-white px-3 py-1">
          <Text className="text-sm font-bold text-ps-on-selection">
            {system(game.system).short}
          </Text>
        </View>
        <Text numberOfLines={1} className="flex-1 text-2xl font-light text-white">
          {game.title}
        </Text>
        <Text className="text-base text-ps-text-muted">{layout}</Text>
        <Text className="text-base text-white">
          {index + 1} / {games.length}
        </Text>
      </View>
      <View className="flex-1 flex-row gap-12 pt-5">
        {list ? (
          <>
            <View className="w-[950px] gap-2">
              {visible.map((item, i) => {
                const selected = start + i === index && focused
                return (
                  <View
                    key={item.id}
                    className={
                      selected
                        ? 'h-[96px] flex-row items-center gap-6 rounded-lg bg-white px-5'
                        : 'h-[96px] flex-row items-center gap-6 rounded-lg bg-ps-surface px-5'
                    }
                  >
                    <Cover game={item} width={58} height={76} />
                    <Text
                      numberOfLines={1}
                      className={
                        selected
                          ? 'flex-1 text-lg text-ps-on-selection'
                          : 'flex-1 text-lg text-white'
                      }
                    >
                      {item.title}
                    </Text>
                    <Text
                      className={
                        selected ? 'text-sm text-ps-on-selection' : 'text-sm text-ps-text-muted'
                      }
                    >
                      {system(item.system).short}
                    </Text>
                  </View>
                )
              })}
            </View>
            <View className="flex-1 items-center justify-center gap-6 pb-8">
              <Cover game={game} width={350} height={450} />
              {description && game.about ? (
                <Text numberOfLines={1} className="text-sm text-white">
                  {game.about}
                </Text>
              ) : null}
              {showStats ? <Figures game={game} /> : null}
            </View>
          </>
        ) : (
          <View className="flex-1" style={{ gap: compact ? 27 : 28 }}>
            {Array.from({ length: Math.ceil(visible.length / columns) }, (_, row) => (
              <View key={visible[row * columns]?.id} className="flex-row" style={{ gap }}>
                {visible.slice(row * columns, (row + 1) * columns).map((item) => (
                  <View key={item.id} className="gap-3" style={{ width }}>
                    <Cover
                      game={item}
                      width={width}
                      height={compact ? 200 : 310}
                      active={item.id === game.id && focused}
                    />
                    {!compact ? (
                      <Text numberOfLines={1} className="text-sm text-white">
                        {item.title}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}
        {games.length > columns * rows ? (
          <View className="absolute right-[-36px] top-5 h-[700px] w-[4px] rounded-full bg-white/20">
            <View
              className="absolute w-[4px] rounded-full bg-white"
              style={{
                top: (700 * start) / columns / Math.ceil(games.length / columns),
                height: (700 * rows) / Math.ceil(games.length / columns),
              }}
            />
          </View>
        ) : null}
      </View>
    </View>
  )
}
