import { Text, View } from '@prosperokit/react'
import { titleLines } from '@/lib/titles'
import { cn } from '@/lib/utils'

/** How much wider bold letters are than the widths that `textWidth` counts with. */
export const BOLD = 1.1

interface LinesProps {
  children: string
  width: number
  /** The size of the type, which `className` may set as well. */
  size: number
  most?: number
  /** Bold letters are wider, so fewer of them fit. */
  bold?: boolean
  className?: string
}

/**
 * Text on as many lines as it takes, up to `most`; what is left over ends in dots.
 * The engine indents every line but the first when it breaks and shortens a text itself.
 */
export function Lines({ children, width, size, most = 2, bold, className }: LinesProps) {
  return (
    <View style={{ width }}>
      {titleLines(children, width, bold ? size * BOLD : size, most).map((line, i) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change places
          key={i}
          numberOfLines={1}
          className={cn(bold && 'font-bold', className)}
          style={{ width, fontSize: size, lineHeight: Math.round(size * 1.34) }}
        >
          {line}
        </Text>
      ))}
    </View>
  )
}
