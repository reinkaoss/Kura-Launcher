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

/**
 * What of the native code is started: the 3D shelf, or only what looks at pictures, for a
 * tab that opens as a grid or a list.
 */
export type NativeUse = 'shelf' | 'pictures'
type State = 'unknown' | 'asking' | 'clear'
// Each once every time the app is started.
const states: Record<NativeUse, State> = { shelf: 'unknown', pictures: 'unknown' }
/** The 3D shelf looks at pictures too. */
const isClear = (use: NativeUse) => states[use] === 'clear' || states.shelf === 'clear'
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
export const startMarked = () => until(() => !Object.values(states).includes('asking'))

/** Resolves once the marker is gone again: when `useStarting` is false. */
export const startProven = () => until(() => !marked)

/** Call before closing the app on purpose, so that it is not taken for a crash. */
export function startIsOver(): Promise<void> {
  return Object.values(states).includes('clear') ? endStart() : Promise.resolve()
}

/**
 * Guards against an app that dies every time it starts. A marker is left on the
 * console before the native code is first used and taken away once that has gone
 * well for a while. A marker that is still there at the next start means the
 * last one never got that far: `onCrashed` runs and the native code is not used.
 *
 * Only on the console: a preview is closed and reloaded all the time, and cannot
 * take the computer down with it.
 *
 * Without an answer about the marker there is no safeguard, so the shelf is given up
 * for this session.
 *
 * `use` is `null` while nothing of it is wanted. Returns whether it may be started now.
 */
export function useSafeStart(use: NativeUse | null, onCrashed: () => void): boolean {
  const guarded = useAppInfo().platform === 'ps5'
  const [, again] = useState(0)
  useEffect(() => subscribe(() => again((n) => n + 1)), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, whoever asks
  useEffect(() => {
    if (!use || !guarded || isClear(use) || states[use] === 'asking') return
    states[use] = 'asking'
    // The marker of the other use would look like that of a crash.
    if (marked) void startProven().then(() => begin(use))
    else begin(use)
  }, [use, guarded])

  function begin(use: NativeUse) {
    setMarked(true)
    const settle = (next: State) => {
      clearTimeout(late)
      states[use] = next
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
  }

  return use !== null && (!guarded || isClear(use))
}
