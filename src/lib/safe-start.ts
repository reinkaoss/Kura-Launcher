import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { beginStart, endStart } from '@/server/start'
import { stage } from './stage'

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
/** From asking for the marker until it is gone again. */
let marked = false

function setMarked(next: boolean): void {
  marked = next
  for (const listener of waiting) listener()
}

function subscribe(listener: () => void) {
  waiting.add(listener)
  return () => {
    waiting.delete(listener)
  }
}

/**
 * True while the marker may be there. Nothing slow may be asked of the server side
 * until then: the marker is taken away in the same queue, and a game started in the
 * meantime would leave it behind, which looks like a crash.
 */
export function useStarting(): boolean {
  return useSyncExternalStore(subscribe, () => marked)
}

async function until(done: () => boolean): Promise<void> {
  // Whoever starts the shelf does so in the same breath as whoever asks this.
  await new Promise((next) => setTimeout(next, 0))
  if (done()) return
  await new Promise<void>((resolve) => {
    const stop = subscribe(() => {
      if (!done()) return
      stop()
      resolve()
    })
  })
}

/** Resolves once the marker is there, or none is needed: nothing may be asked before it. */
export const startMarked = () => until(() => state !== 'asking')

/** Resolves once the marker is gone again: when `useStarting` is false. */
export const startProven = () => until(() => !marked)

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
 * Without an answer about the marker there is no safeguard, so the shelf is given up
 * for this session.
 *
 * Returns whether the 3D shelf may be started now.
 */
export function useSafeStart(wanted: boolean, onCrashed: () => void): boolean {
  const guarded = useAppInfo().platform === 'ps5'
  const [, again] = useState(0)
  useEffect(() => subscribe(() => again((n) => n + 1)), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, whoever asks
  useEffect(() => {
    if (!wanted || !guarded || state !== 'unknown') return
    state = 'asking'
    setMarked(true)
    const settle = (next: typeof state) => {
      clearTimeout(late)
      state = next
      for (const listener of waiting) listener()
    }
    const unsafe = () => stage.fail('could not be started safely')
    const late = setTimeout(unsafe, PATIENCE_MS)
    beginStart().then(
      ({ crashed }) => {
        if (crashed) {
          // The marker goes, so that turning 3D on again in Settings is a fresh try.
          void endStart().finally(() => setMarked(false))
          settle('unknown')
          onCrashed()
          return
        }
        settle('clear')
        // Also when the shelf has failed by then: the app is still here, so it is no crash.
        setTimeout(() => void endStart().finally(() => setMarked(false)), PROVEN_MS)
      },
      () => {
        unsafe()
        settle('clear')
        // It may have been left all the same.
        void endStart().finally(() => setMarked(false))
      },
    )
  }, [wanted, guarded])
  return wanted && (!guarded || state === 'clear')
}
