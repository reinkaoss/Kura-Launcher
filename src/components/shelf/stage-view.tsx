import { Image, View } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import { stage, VIEW } from '@/lib/stage'

/** The cases and what is behind them, full screen. `onReady` runs each time it is on screen anew. */
export function StageView({ onReady }: { onReady: () => void }) {
  const [uri, setUri] = useState<string>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per mount
  useEffect(() => {
    let here = true
    stage.start().then(
      (u) => {
        if (!here) return
        setUri(u)
        onReady()
      },
      (e: unknown) => console.error('shelf.start', e),
    )
    return () => {
      here = false
    }
  }, [])
  return (
    <View className="absolute left-0 top-0" style={VIEW}>
      {uri ? <Image source={uri} style={VIEW} resizeMode="stretch" testID="stage" /> : null}
    </View>
  )
}
