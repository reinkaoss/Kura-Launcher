import { Image, Pressable, Text, View } from '@prosperokit/react'
import type { CoverChoice } from '@/server/covers'
import { useArt } from './art'
import { stance, standing } from './cover'

interface CoverGridProps {
  choices: CoverChoice[]
  /** The cover being downloaded. */
  saving?: string
  /** Whether one of the covers has the focus, so that the others step back. */
  among: boolean
  onFocus: () => void
  onChoose: (choice: CoverChoice) => void
}

/** A small picture from the internet: it takes a moment, and may not come. */
function Preview({ source }: { source: string }) {
  const { ratio, failed, events } = useArt(source)
  return (
    <>
      {ratio ? null : (
        <Text className="absolute text-xs text-ps-text-muted">
          {failed ? 'Not available' : 'Loading…'}
        </Text>
      )}
      {failed ? null : (
        <Image
          source={source}
          resizeMode="contain"
          style={{ width: 180, height: 270 }}
          {...events}
        />
      )}
    </>
  )
}

export function CoverGrid({ choices, saving, among, onFocus, onChoose }: CoverGridProps) {
  return (
    <View className="flex-row flex-wrap gap-5 px-5">
      {choices.map((choice, i) => (
        <Pressable
          key={choice.url}
          testID={`cover-${i}`}
          onFocus={onFocus}
          onPress={() => onChoose(choice)}
          className="w-[180px]"
        >
          {({ focused }) => (
            <View className={stance(standing(focused, among))} style={{ gap: 8 }}>
              <View className="h-[270px] w-[180px] items-center justify-center overflow-hidden rounded-sm bg-ps-surface">
                <Preview source={choice.preview} />
              </View>
              <Text
                className={
                  focused ? 'text-center text-xs text-white' : 'text-center text-xs text-white/80'
                }
              >
                {saving === choice.url ? 'Saving…' : choice.source}
              </Text>
            </View>
          )}
        </Pressable>
      ))}
    </View>
  )
}
