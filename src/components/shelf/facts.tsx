import { Icon, Text, View } from '@prosperokit/react'
import type { Game } from '@/lib/games'
import { type Grades, played, type Stats } from '@/lib/stats'
import { isTile } from '@/lib/systems'
import { SystemBadge } from './system-badge'

export const GRADES = ['platinum', 'gold', 'silver', 'bronze'] as const
export const COLOURS = {
  platinum: '#b8e6ff',
  gold: '#ffcf71',
  silver: '#c8cfd9',
  bronze: '#d99267',
}

/** A cup in the colour of its grade. */
export function Cup({ grade, height }: { grade: keyof Grades; height: number }) {
  return (
    <Icon
      size={height}
      color={COLOURS[grade]}
      icon={{
        viewBox: [32, 38],
        paths: [
          {
            d: 'M8 4 H24 V14 A8 8 0 0 1 16 22 A8 8 0 0 1 8 14 Z M14.4 21 H17.6 V28 H14.4 Z M9 28 H23 V33 H9 Z',
            fill: 'currentColor',
          },
          {
            d: 'M8 7 H3.5 V10 A6 6 0 0 0 9 16 M24 7 H28.5 V10 A6 6 0 0 1 23 16',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2.4,
          },
        ],
      }}
    />
  )
}

function Fact({ children }: { children: string }) {
  return (
    <Text numberOfLines={1} className="text-[25px] font-semibold text-white/90">
      {children}
    </Text>
  )
}

/** What is known about a game, in one line below its title. */
export function Facts({ game, stats, notes }: { game: Game; stats?: Stats; notes: string[] }) {
  const known = isTile(game.system) ? undefined : stats
  const time = known?.playSeconds === undefined ? undefined : played(known.playSeconds)
  const trophies = known?.trophies
  return (
    <View testID="facts" className="h-[42px] flex-row items-center gap-[30px]">
      <SystemBadge id={game.system} />
      {time ? <Fact>{time}</Fact> : null}
      {trophies?.total ? (
        <View testID="trophies" className="flex-row items-center gap-[22px]">
          {GRADES.map((grade) => (
            <View key={grade} className="flex-row items-center gap-[8px]">
              <Cup grade={grade} height={36} />
              <Fact>{String(trophies[grade])}</Fact>
            </View>
          ))}
        </View>
      ) : null}
      {notes.map((note) => (
        <Fact key={note}>{note}</Fact>
      ))}
    </View>
  )
}
