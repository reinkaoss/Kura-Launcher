import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import { beginStart, endStart } from '@/server/start'

/**
 * How long after its start the 3D shelf counts as working. Its first picture takes
 * a fraction of a second, and an app closed by hand before this looks like a crash.
 */
const PROVEN_MS = 2000

/** How long to wait for the marker. The console's storage may be busy or full. */
const PATIENCE_MS = 3000

// Once each time the app is started.
let state: 'unknown' | 'asking' | 'clear' = 'unknown'
const waiting = new Set<() => void>()

/** Call before closing the app on purpose, so that it is not taken for a crash. */
export function startIsOver(): Promise<void> {
  return state === 'clear' ? endStart() : Promise.resolve()
}

/**
 * Guards against an app that dies every time it starts. A marker is left on the
 * console before the 3D shelf is first started and taken away once the shelf has
 * drawn for a while. A marker that is still there at the next start means the
 * last one never got that far: `onCrashed` runs and the shelf is not started.
 *
 * Only on the console: a preview is closed and reloaded all the time, and cannot
 * take the computer down with it.
 *
 * Returns whether the 3D shelf may be started now.
 */
export function useSafeStart(wanted: boolean, onCrashed: () => void): boolean {
  const guarded = useAppInfo().platform === 'ps5'
  const [, again] = useState(0)
  useEffect(() => {
    const listener = () => again((n) => n + 1)
    waiting.add(listener)
    return () => {
      waiting.delete(listener)
    }
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, whoever asks
  useEffect(() => {
    if (!wanted || !guarded || state !== 'unknown') return
    state = 'asking'
    const settle = (next: typeof state) => {
      clearTimeout(late)
      state = next
      for (const listener of waiting) listener()
    }
    const late = setTimeout(() => settle('clear'), PATIENCE_MS)
    beginStart().then(
      ({ crashed }) => {
        if (crashed) {
          // The marker goes, so that turning 3D on again in Settings is a fresh try.
          void endStart()
          settle('unknown')
          onCrashed()
          return
        }
        settle('clear')
        // Also when the shelf has failed by then: the app is still here, so it is no crash.
        setTimeout(() => void endStart(), PROVEN_MS)
      },
      () => settle('clear'),
    )
  }, [wanted, guarded])
  return wanted && (!guarded || state === 'clear')
}
