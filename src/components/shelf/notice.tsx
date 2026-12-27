import { Text, View } from '@prosperokit/react'
import { cn } from '@/lib/utils'

/** In the middle of a page that has nothing to show, and what to do about it. */
export function Notice({
  title,
  advice,
  action,
  focused = true,
}: {
  title: string
  advice?: string
  /** What Cross does here, drawn as the button it is. */
  action?: string
  /** Whether Cross does it now. */
  focused?: boolean
}) {
  return (
    <View testID="notice" className="flex-1 items-center justify-center gap-4 px-[96px]">
      <Text numberOfLines={1} className="text-2xl font-light text-ps-text">
        {title}
      </Text>
      {advice ? <Text className="text-lg text-white/80">{advice}</Text> : null}
      {action ? (
        <View
          className={cn(
            'mt-4 h-[64px] min-w-[288px] items-center justify-center rounded-full px-12',
            focused ? 'bg-ps-selection' : 'bg-white/20',
          )}
        >
          <Text
            className={cn('text-lg font-normal', focused ? 'text-ps-on-selection' : 'text-white')}
          >
            {action}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
