import { Text, View } from '@prosperokit/react'
import { titleLines } from '@/lib/titles'

interface LinesProps {
  children: string
  width: number
  /** The size of the type, which `className` may set as well. */
  size: number
  most?: number
  className?: string
}

/**
 * Text on as many lines as it takes, up to `most`; what is left over ends in dots.
 * The engine indents every line but the first when it breaks and shortens a text itself.
 */
export function Lines({ children, width, size, most = 2, className }: LinesProps) {
  return (
    <View style={{ width }}>
      {titleLines(children, width, size, most).map((line, i) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change places
          key={i}
          numberOfLines={1}
          className={className}
          style={{ width, fontSize: size, lineHeight: Math.round(size * 1.34) }}
        >
          {line}
        </Text>
      ))}
    </View>
  )
}
