import { Image, Pressable, Text, View } from '@prosperokit/react'
import type { CoverChoice } from '@/server/covers'

interface CoverGridProps {
  choices: CoverChoice[]
  /** The cover being downloaded. */
  saving?: string
  onChoose: (choice: CoverChoice) => void
}

export function CoverGrid({ choices, saving, onChoose }: CoverGridProps) {
  return (
    <View className="flex-row flex-wrap gap-5 px-5">
      {choices.map((choice, i) => (
        <Pressable
          key={choice.url}
          testID={`cover-${i}`}
          onPress={() => onChoose(choice)}
          className="w-[180px] gap-2 opacity-70 transition-all duration-150 focus:scale-[1.08] focus:opacity-100"
        >
          {({ focused }) => (
            <>
              <View className="h-[270px] w-[180px] items-center justify-center overflow-hidden rounded-sm bg-ps-surface">
                <Image
                  source={choice.preview}
                  resizeMode="contain"
                  style={{ width: 180, height: 270 }}
                />
              </View>
              <Text
                className={
                  focused ? 'text-center text-xs text-white' : 'text-center text-xs text-white/80'
                }
              >
                {saving === choice.url ? 'Saving…' : choice.source}
              </Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  )
}
