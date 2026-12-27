import { Text, View } from '@prosperokit/react'

/** In the middle of a page that has nothing to show, and what to do about it. */
export function Notice({
  title,
  advice,
  action,
}: {
  title: string
  advice?: string
  /** What Cross does here, drawn as the button it is. */
  action?: string
}) {
  return (
    <View testID="notice" className="flex-1 items-center justify-center gap-4 px-[96px]">
      <Text numberOfLines={1} className="text-2xl font-light text-ps-text">
        {title}
      </Text>
      {advice ? <Text className="text-lg text-white/80">{advice}</Text> : null}
      {action ? (
        <View className="mt-4 h-[64px] min-w-[288px] items-center justify-center rounded-full bg-ps-selection px-12">
          <Text className="text-lg font-normal text-ps-on-selection">{action}</Text>
        </View>
      ) : null}
    </View>
  )
}
