import { Image, ScrollView, Text, usePadButton, View } from '@prosperokit/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Card } from '@/components/ui/card'
import { ROWS } from '@/library'

export const Route = createFileRoute('/')({ component: Home })

// Plastic case colours per section
const CASES: Record<string, { body: string; band: string; ink: string }> = {
  PS5: { body: '#2f6fd0', band: '#f4f6f8', ink: '#111111' },
  PS4: { body: '#0a4ea3', band: '#0a4ea3', ink: '#ffffff' },
  'Switch 2': { body: '#d7101c', band: '#d7101c', ink: '#ffffff' },
}

function GameCase({ system, cover, big }: { system: string; cover: string; big: boolean }) {
  const style = CASES[system] ?? CASES.PS5
  const width = big ? 300 : 220
  const height = big ? 450 : 330
  const band = big ? 46 : 34

  return (
    <View style={{ backgroundColor: style.body, padding: 7 }}>
      <View style={{ height: band, backgroundColor: style.band, justifyContent: 'center', paddingLeft: 12 }}>
        <Text style={{ color: style.ink, fontSize: big ? 24 : 18, fontWeight: 'bold' }}>{system}</Text>
      </View>
      <Image source={cover} resizeMode="cover" style={{ width, height }} />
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
            <Card key={item.name} focusable autoFocus={i === 0} testID={`cover-${i}`} onFocus={() => setIndex(i)}>
              <GameCase system={row.title} cover={item.cover} big={i === index} />
            </Card>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
