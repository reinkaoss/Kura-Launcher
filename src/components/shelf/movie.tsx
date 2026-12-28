import { custom } from '@prosperokit/native/client'
import { Image } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import type { Game } from '@/lib/games'
import { stage, VIEW } from '@/lib/stage'
import { isTile } from '@/lib/systems'
import { clearClipMarker, prepareClip } from '@/server/clips'

let failed = false
let serial = 0
type Screen = 'flat' | 'three' | 'cinema'

/** No frames cross the JS bridge. Only the current selection can present a frame. */
export function useMovie(game: Game | undefined, screen: Screen | undefined) {
  const [visible, setVisible] = useState<{ key: string; opacity: number }>()
  const title = game?.title,
    system = game?.system
  const key = JSON.stringify([screen, game?.id, system, title])
  useEffect(() => {
    setVisible(undefined)
    if (!screen || !system || !title || isTile(system) || failed) return
    const id = `${Date.now()}-${++serial}`
    const three = screen === 'three'
    let live = true,
      started = false,
      cleared = false
    const clear = () => {
      if (!cleared) void clearClipMarker({ data: id }).catch(() => {})
      cleared = true
    }
    const stop = () => {
      void custom.video
        .step({ id, three, stop: true })
        .then(() => {
          if (three) stage.wake()
        })
        .catch(() => {})
      clear()
    }
    const run = async () => {
      let prepared = false
      try {
        while (live) {
          const result = await prepareClip({ data: { id, title, system } })
          if (result === 'again') continue
          prepared = result
          break
        }
        if (!prepared || !live) {
          if (prepared) stop()
          return
        }
        started = true
        let frames = 0
        while (live) {
          const alpha = await custom.video.step({ id, three })
          if (!live) return
          if (alpha < 0) throw new Error('Cannot play clip')
          if (alpha === 0) continue
          if (three) stage.wake()
          else if (frames < 6) setVisible({ key, opacity: alpha })
          if (++frames === 12) clear()
        }
      } catch {
        if (live && prepared) {
          failed = true
          setVisible(undefined)
          stop()
        }
      } finally {
        if (!prepared) clear()
      }
    }
    const timer = setTimeout(() => void run(), 1500)
    return () => {
      live = false
      clearTimeout(timer)
      if (started) stop()
    }
  }, [key, screen, system, title])
  return visible?.key === key ? visible.opacity : 0
}

export function Movie({ opacity }: { opacity: number }) {
  return opacity > 0 ? (
    <Image
      source="shelf://movie"
      testID="movie"
      resizeMode="cover"
      style={{ position: 'absolute', left: 0, top: 0, ...VIEW, opacity }}
    />
  ) : null
}
