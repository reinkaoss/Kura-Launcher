import { Image, ScrollView, Text, usePadButton, View } from '@prosperokit/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Card } from '@/components/ui/card'
import { ROWS } from '@/library'

export const Route = createFileRoute('/')({ component: Home })

// Plastic case colours per section
const CASES: Record<string, { body: string; band: string; ink: string }> = {
  N64: { body: '#3a3a3a', band: '#3a3a3a', ink: '#ffffff' },
  PS5: { body: '#2f6fd0', band: '#f4f6f8', ink: '#111111' },
  PS4: { body: '#0a4ea3', band: '#0a4ea3', ink: '#ffffff' },
  'Switch 2': { body: '#d7101c', band: '#d7101c', ink: '#ffffff' },
}

type Game = (typeof ROWS)[number]['games'][number]

function GameCase({ system, game, big }: { system: string; game: Game; big: boolean }) {
  const style = CASES[system] ?? CASES.PS5
  const long = big ? 420 : 310
  // Tall boxes share a height, wide boxes (like N64) share a width
  const width = game.ratio > 1 ? long : Math.round(long * game.ratio)
  const height = game.ratio > 1 ? Math.round(long / game.ratio) : long
  const image = game.cover ? (
    <Image
      source={game.cover}
      resizeMode="contain"
      style={{ width, height }}
    />
  ) : (
    <View style={{ width, height, justifyContent: 'center', padding: 16 }}>
      <Text className="text-xl font-bold text-white">{game.name}</Text>
    </View>
  )

  return (
    <View
      style={{
        borderRadius: 10,
        backgroundColor: style.body,
        shadowColor: '#000000',
        shadowOffset: { width: 14, height: 18 },
        shadowOpacity: 0.6,
        shadowRadius: 22,
      }}
    >
      <View style={{ flexDirection: 'row', borderRadius: 10, overflow: 'hidden' }}>
        {/* spine */}
        <View style={{ width: 14, backgroundColor: style.body }}>
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 5, backgroundColor: 'rgba(255,255,255,0.28)' }} />
          <View style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: 4, backgroundColor: 'rgba(0,0,0,0.45)' }} />
        </View>
        {/* front, with a plastic rim for art that has no console banner */}
        <View style={{ padding: game.retail ? 0 : 5 }}>
          {game.retail ? null : (
            <View style={{ height: 34, backgroundColor: style.band, justifyContent: 'center', paddingLeft: 10 }}>
              <Text style={{ color: style.ink, fontSize: 18, fontWeight: 'bold' }}>{system}</Text>
            </View>
          )}
          {image}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.35)' }} />
          <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 5, backgroundColor: 'rgba(0,0,0,0.35)' }} />
        </View>
        {/* opening edge */}
        <View style={{ width: 5, backgroundColor: 'rgba(0,0,0,0.3)' }} />
      </View>
    </View>
  )
}

function Home() {
  const [rowIndex, setRowIndex] = useState(0)
  const [index, setIndex] = useState(0)
  const row = ROWS[rowIndex]
  const game = row.games[index] ?? row.games[0]

  function showRow(next: number) {
    setRowIndex((next + ROWS.length) % ROWS.length)
    setIndex(0)
  }

  usePadButton('l1', () => showRow(rowIndex - 1))
  usePadButton('r1', () => showRow(rowIndex + 1))

  return (
    <View className="flex-1 justify-between">
      {game.hero ? (
        <View style={{ position: 'absolute', top: -144, left: -96, width: 1920, height: 1080 }}>
          <Image
            key={game.hero}
            source={game.hero}
            resizeMode="cover"
            style={{ width: 1920, height: 1080, opacity: 0.35 }}
          />
        </View>
      ) : null}

      <View className="gap-3">
        <View className="flex-row gap-4">
          {ROWS.map((section, i) => (
            <Card key={section.title} focusable testID={`section-${i}`} className="px-6 py-2" onPress={() => showRow(i)}>
              <Text className={i === rowIndex ? 'text-xl font-bold text-ps-text' : 'text-xl text-ps-text-muted'}>
                {section.title}
              </Text>
            </Card>
          ))}
        </View>
        <Text className="text-4xl font-bold text-ps-text">{game.name}</Text>
        <Text className="text-base text-ps-text-muted">{game.about}</Text>
      </View>

      <ScrollView horizontal key={row.title}>
        <View className="flex-row items-end gap-6 p-4">
          {row.games.map((item, i) => (
            <Card key={item.name} focusable className="rounded-[12px] overflow-visible bg-transparent" autoFocus={i === 0} testID={`cover-${i}`} onFocus={() => setIndex(i)}>
              <GameCase system={row.title} game={item} big={i === index} />
            </Card>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
