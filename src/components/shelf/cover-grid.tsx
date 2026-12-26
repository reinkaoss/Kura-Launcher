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
          className="w-[180px] gap-2 transition-all duration-150 focus:scale-[1.05]"
        >
          {({ focused }) => (
            <>
              <View
                className="h-[270px] w-[180px] items-center justify-center overflow-hidden rounded-sm bg-ps-surface"
                style={
                  focused ? { outlineWidth: 4, outlineColor: '#ffffff', outlineOffset: 4 } : {}
                }
              >
                <Image
                  source={choice.preview}
                  resizeMode="contain"
                  style={{ width: 180, height: 270 }}
                />
              </View>
              <Text className="text-center text-xs text-ps-text-muted">
                {saving === choice.url ? 'Saving…' : choice.source}
              </Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  )
}
