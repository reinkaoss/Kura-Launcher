import { Image, Text, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'
import { Figures } from './figures'

// Local title art works even if the console has never looked up a game online.
const logos = import.meta.glob<string>('../../art/*-logo.png', {
  eager: true,
  import: 'default',
  query: '?url',
})

/** The room for a logo. Scale to fit without changing its aspect ratio. */
const LOGO = { width: 540, height: 146 }

/**
 * The size each logo is drawn at, or null for one that cannot be read. Kept here
 * because a picture reports that it has loaded only the first time: a logo shown
 * again, after another view or page, would wait for that report for ever.
 */
const sizes = new Map<string, typeof LOGO | null>()

function Logo({ source, title }: { source: string; title: string }) {
  const [, redraw] = useState(0)
  const size = sizes.get(source)
  const know = (known: typeof LOGO | null) => {
    sizes.set(source, known)
    redraw((n) => n + 1)
  }
  if (size === null) return <Title>{title}</Title>
  return (
    <View>
      <Image
        testID="logo"
        source={source}
        resizeMode="contain"
        onLoad={({ nativeEvent: e }) => {
          const scale = Math.min(
            LOGO.width / Math.max(1, e.width),
            LOGO.height / Math.max(1, e.height),
          )
          know({ width: e.width * scale, height: e.height * scale })
        }}
        onError={() => know(null)}
        style={{ ...(size ?? LOGO), opacity: size ? 1 : 0 }}
      />
    </View>
  )
}

// `numberOfLines` above 1 indents the second line, so the height is what limits these.
function Title({ children }: { children: string }) {
  return (
    <View className="w-[640px] max-h-[144px] overflow-hidden">
      <Text testID="title" className="text-center text-4xl font-light text-ps-text">
        {children}
      </Text>
    </View>
  )
}

interface GameInfoProps {
  clearColumn: boolean
  showStats: boolean
  description: boolean
  game: Game
  /** Availability and other exceptional states. */
  details: string
  /** What pressing play is called here; nothing when it cannot be started. */
  play?: string
  onPlay: () => void
  onMore: () => void
}

/** Center the whole stack within the clear space above or beside the cases. */
export function GameInfo({
  clearColumn,
  game,
  showStats,
  description,
  details,
  play,
  onPlay,
  onMore,
}: GameInfoProps) {
  const logo = logos[`../../art/${game.art}-logo.png`] ?? game.logo
  return (
    <View
      testID="info"
      className="absolute right-[96px] top-0 w-[640px] items-center justify-center gap-4"
      // The top bar ends at y=120. A clear column spans y=120…960 around screen centre.
      style={{ height: clearColumn ? 840 : 400 }}
    >
      {logo ? <Logo key={logo} source={logo} title={game.title} /> : <Title>{game.title}</Title>}
      {details || (description && game.about) ? (
        <Text
          testID="about"
          numberOfLines={1}
          className="w-[640px] text-center text-sm font-normal text-white"
        >
          {[details, description && game.about].filter(Boolean).join('   ·   ')}
        </Text>
      ) : null}
      {showStats ? <Figures game={game} /> : null}
      <View className="flex-row items-center gap-4">
        {play ? (
          <Button
            testID="play"
            variant="default"
            className="min-w-[288px] px-12"
            labelClassName="text-lg font-normal"
            onPress={onPlay}
          >
            {play}
          </Button>
        ) : null}
        <Button
          testID="more"
          variant="secondary"
          className="w-[64px] gap-[6px] bg-white/20 px-0"
          onPress={onMore}
        >
          {({ focused }) =>
            [0, 1, 2].map((dot) => (
              <View
                key={dot}
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: focused ? colors.onSelection : colors.text,
                }}
              />
            ))
          }
        </Button>
      </View>
    </View>
  )
}
