import { Image, Text, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'

/** The room for a logo. It fills this one way or the other, from the left. */
const LOGO = { width: 480, height: 170 }

function Logo({ source, title }: { source: string; title: string }) {
  const [width, setWidth] = useState<number>()
  const [broken, setBroken] = useState(false)
  if (broken) return <Title>{title}</Title>
  return (
    <View style={LOGO}>
      <Image
        testID="logo"
        source={source}
        resizeMode="contain"
        onLoad={({ nativeEvent: e }) =>
          setWidth(Math.min(LOGO.width, (LOGO.height * e.width) / Math.max(1, e.height)))
        }
        onError={() => setBroken(true)}
        style={{ width: width ?? LOGO.width, height: LOGO.height, opacity: width ? 1 : 0 }}
      />
    </View>
  )
}

// `numberOfLines` above 1 indents the second line, so the height is what limits these.
function Title({ children }: { children: string }) {
  return (
    <View className="max-h-[144px] overflow-hidden">
      <Text testID="title" className="text-4xl font-bold text-ps-text">
        {children}
      </Text>
    </View>
  )
}

interface GameInfoProps {
  game: Game
  /** The line under the tagline: system, and what is unusual about this game. */
  details: string
  /** What pressing play is called here; nothing when it cannot be started. */
  play?: string
  onPlay: () => void
  onMore: () => void
}

/**
 * The game in focus, as the console's own home screen shows it: its logo, a line
 * about it, then Play and the "more" button. It stands at the upper right, where
 * the picture behind is dimmed for it.
 */
export function GameInfo({ game, details, play, onPlay, onMore }: GameInfoProps) {
  return (
    <View testID="info" className="absolute right-[96px] top-[8px] w-[640px] gap-4">
      {game.logo ? (
        <Logo key={game.logo} source={game.logo} title={game.title} />
      ) : (
        <Title>{game.title}</Title>
      )}
      <View className="gap-2">
        {game.about ? (
          <View className="max-h-[76px] overflow-hidden">
            <Text testID="about" className="text-lg text-ps-text">
              {game.about}
            </Text>
          </View>
        ) : null}
        <Text testID="details" numberOfLines={1} className="text-base text-ps-text-muted">
          {details}
        </Text>
      </View>
      <View className="flex-row items-center gap-4 pt-2">
        {play ? (
          <Button
            testID="play"
            variant="secondary"
            className="min-w-[260px] px-12"
            labelClassName="text-lg font-bold"
            onPress={onPlay}
          >
            {play}
          </Button>
        ) : null}
        <Button
          testID="more"
          variant="secondary"
          className="w-[64px] gap-[6px] px-0"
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
