import { Image, View } from '@prosperokit/react'
import { colors } from '@prosperokit/ui/theme'
import { Button } from '@/components/ui/button'
import type { Game } from '@/lib/games'
import { isInk } from '@/lib/heroes'
import { useArt } from './art'
import { Figures } from './figures'
import { Lines } from './lines'

/** The room for a logo. Scaled to fit without changing its shape. */
const LOGO = { width: 540, height: 132 }

function Logo({ source, title }: { source: string; title: string }) {
  const { ratio, failed, events } = useArt(source)
  if (failed) return <Title>{title}</Title>
  const size = ratio
    ? {
        width: Math.min(LOGO.width, LOGO.height * ratio),
        height: Math.min(LOGO.height, LOGO.width / ratio),
      }
    : LOGO
  return (
    <Image
      testID="logo"
      source={source}
      resizeMode="contain"
      // Drawn in black, for paper: it takes the colour of the text here.
      style={isInk(source) ? { ...size, tintColor: colors.text } : size}
      {...events}
    />
  )
}

function Title({ children }: { children: string }) {
  return (
    <View testID="title">
      <Lines width={640} size={56} className="text-center font-light text-ps-text">
        {children}
      </Lines>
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
  const logo = game.logo
  return (
    <View
      testID="info"
      className="absolute right-[96px] top-0 w-[640px] items-center justify-center gap-4"
      // The top bar ends at y=120. A clear column spans y=120…960 around screen centre.
      style={{ height: clearColumn ? 840 : 400 }}
    >
      {logo ? <Logo key={logo} source={logo} title={game.title} /> : <Title>{game.title}</Title>}
      {details || (description && game.about) ? (
        <View testID="about">
          <Lines width={640} size={20} className="text-center font-normal text-white">
            {[details, description && game.about].filter(Boolean).join('  ·  ')}
          </Lines>
        </View>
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
          className="w-[64px] gap-[6px] bg-white/20 px-0 focus:ring-[3px] focus:ring-ps-accent-strong focus:ring-offset-4"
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
