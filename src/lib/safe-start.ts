import { pad } from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { beginStart, endStart } from '@/server/start'
import { soundsRead } from './sounds'
import { stage } from './stage'

/** How long the native code must have gone on well after its first work, to count as working. */
const PROVEN_MS = 2000

/** The same without any work for it: an empty shelf, or games without a picture. */
const IDLE_MS = 8000

/** The longest that the first games may take to be drawn. */
const DRAWN_MS = 30_000

/** How long a page may take to say what it wants. */
const UNDECIDED_MS = 3000

/** How long to wait for the marker before the flat shelf is shown instead of nothing. */
const OVERDUE_MS = 1000

/**
 * What of the native code is started: the 3D shelf, only what looks at pictures, for a tab
 * that opens as a grid or a list, or what reads and plays the sounds of the console.
 */
export type NativeUse = 'shelf' | 'pictures' | 'sound'
/** Why it is not started, and is to be switched off: the last start never ended, or L2 is held. */
export type Unsafe = 'crashed' | 'held'

/** L2 among the pressed buttons, as the console numbers them. */
const L2 = 0x0100

/** The controller may be there a little later than the app: how often it is asked, how far apart. */
const PAD_ASKS = 20
const PAD_MS = 50

/** On its way there and back it may be waiting behind an artwork look-up of ten seconds. */
let marker: 'none' | 'written' | 'there' | 'removed' = 'none'
/** Whether this app is about to be closed. Nothing is started then. */
let leaving = false
/** Whether it is known what is wanted. The first page says so once it has read the settings. */
let decided = false
/** How many starts have been waiting for long. */
let overdue = 0
/** Whether L2 was held when the app opened, and whether that has been acted on. */
let held: Promise<boolean> | undefined
let heeded = false
/** What may be started, each once every time the app is opened. */
const clear = new Set<NativeUse>()
/** And has done its first work. */
const proved = new Set<NativeUse>()
/** How many of them the marker is kept for. */
let watched = 0
const waiting = new Set<() => void>()

/** The 3D shelf looks at pictures too. */
const isClear = (use: NativeUse) => clear.has(use) || (use === 'pictures' && clear.has('shelf'))

/** Sounds that went well say nothing about pictures. */
const hasReadPictures = () => proved.has('shelf') || proved.has('pictures')

const noop = () => {}
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

let hasRead = () => {}
const firstRead = new Promise<void>((done) => {
  hasRead = done
})
/** Call when the native code has read a picture. */
export const pictureRead = () => hasRead()

/** The first work of each. Only a crash before the end of that is sure to be noticed. */
const work: Record<NativeUse, () => Promise<void>> = {
  shelf: () => Promise.race([stage.drawn, idle()]),
  pictures: () => Promise.race([firstRead, pause(IDLE_MS)]),
  sound: () => Promise.race([soundsRead(), pause(IDLE_MS)]),
}

async function idle(): Promise<void> {
  await pause(IDLE_MS)
  if (stage.hasGames) await pause(DRAWN_MS - IDLE_MS)
}

async function isHeld(): Promise<boolean> {
  for (let ask = 0; ask < PAD_ASKS; ask++) {
    if (ask > 0) await pause(PAD_MS)
    const state = await pad.state().catch(() => null)
    if (!state) return false
    if (state.buttons & L2) return true
    // The console says so of its own menus too, and then nothing of the buttons.
    if (state.connected && !state.intercepted) return false
  }
  return false
}

/**
 * Whether L2 is held while the app opens: the way in when 3D cases or sounds stop the app
 * each time, and the marker is lost with them.
 */
const wasHeld = () => (held ??= isHeld())

/**
 * The same for what the marker does not guard, and what a safe start is to keep away all the
 * same: anything the app would send to the payload loader by itself.
 */
export const heldAtStart = (): Promise<boolean> => wasHeld().catch(() => false)

function tell(): void {
  for (const listener of [...waiting]) listener()
}

function setMarker(next: typeof marker): void {
  marker = next
  tell()
}

function decide(): void {
  if (decided) return
  decided = true
  tell()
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
export const useStarting = () => useSyncExternalStore(subscribe, isStarting)

/** The same, for what is not drawn. */
export const isStarting = () => marker !== 'none'

async function until(done: () => boolean): Promise<void> {
  if (done()) return
  await new Promise<void>((resolve) => {
    const stop = subscribe(() => {
      if (!done()) return
      stop()
      resolve()
    })
  })
}

/** Resolves when `isStarting` is false. */
export const startEnded = () => until(() => !isStarting())

/** The page that decides may never be opened. */
async function untilDecided(done: () => boolean): Promise<void> {
  if (!decided) setTimeout(decide, UNDECIDED_MS)
  // What is on the page asks before the page itself has said what it wants.
  await null
  await until(() => decided && done())
}

/**
 * Resolves once the marker is there, or none is needed: nothing may be asked before it, and no
 * native code used.
 */
export const startMarked = () =>
  untilDecided(() => marker !== 'written' && (marker !== 'removed' || hasReadPictures()))

/** Resolves once the marker is gone again: when `useStarting` is false. */
export const startProven = () => untilDecided(() => marker === 'none')

/**
 * Call before the app is closed on purpose, by itself or by websrv, so that it is not taken
 * for a crash. It may never resolve, when the console's storage does not answer.
 */
export async function startIsOver(): Promise<void> {
  leaving = true
  while (marker !== 'none') {
    if (marker === 'there') await unmark()
    else await until(() => marker === 'none' || marker === 'there')
  }
}

/** Call when the app was not closed after all. */
export function startGoesOn(): void {
  leaving = false
  tell()
}

async function unmark(): Promise<void> {
  setMarker('removed')
  await endStart().catch(() => {})
  setMarker('none')
}

/** Leaves the marker, unless there is a reason not to start. */
async function reasonNotTo(): Promise<Unsafe | null> {
  const first = !heeded
  heeded = true
  if (first && (await wasHeld())) return 'held'
  return (await beginStart()).crashed ? 'crashed' : null
}

/** Whether the marker is there now, for `use`. If not, nothing may be started. */
async function mark(use: NativeUse, onUnsafe: (why: Unsafe) => void): Promise<boolean> {
  setMarker('written')
  try {
    // However long that takes: the console ends what gets no answer, with an error.
    const why = await reasonNotTo()
    if (!why) {
      setMarker('there')
      return true
    }
    // It goes, so that turning anything on again in Settings is a fresh try.
    void unmark()
    onUnsafe(why)
  } catch {
    // Without a marker a crash goes unnoticed, so the shelf is given up for this session. When
    // it was for the sounds, only those stay away.
    if (use !== 'sound') stage.fail('could not be started safely')
    // It may have been left all the same.
    void unmark()
  }
  return false
}

/** Whether `use` may start now, under the marker. Waits for its turn, which may be never. */
async function mayBegin(
  use: NativeUse,
  isWanted: () => boolean,
  onUnsafe: (why: Unsafe) => void,
): Promise<boolean> {
  let isLate = false
  const late = setTimeout(() => {
    isLate = true
    overdue++
    tell()
  }, OVERDUE_MS)
  try {
    const free = () => !leaving && (marker === 'none' || marker === 'there')
    while (!free()) await until(free)
    return isWanted() && (marker === 'there' || (await mark(use, onUnsafe)))
  } finally {
    clearTimeout(late)
    if (isLate) overdue--
  }
}

/** Lets `use` start under the marker, and takes that away once its first work has gone well. */
async function begin(
  use: NativeUse,
  isWanted: () => boolean,
  left: Promise<void>,
  onUnsafe: (why: Unsafe) => void,
): Promise<void> {
  if (!(await mayBegin(use, isWanted, onUnsafe))) return
  watched++
  if (isWanted()) {
    clear.add(use)
    tell()
    await Promise.race([work[use]().then(() => isWanted() && proved.add(use)), left])
  }
  await pause(PROVEN_MS)
  // Also when the shelf has failed by then: the app is still here, so it is no crash.
  if (--watched === 0 && marker === 'there') await unmark()
}

/**
 * Guards against an app that dies every time it starts. A marker is left on the
 * console before the native code is first used and taken away once its first work is
 * done and has gone well for a while. A marker that is still there at the next start means
 * the last one never got that far: `onUnsafe` runs and the native code is not used.
 *
 * Only on the console: a preview is closed and reloaded all the time, and cannot
 * take the computer down with it.
 *
 * `use` is `null` when nothing of it is wanted, `undefined` as long as that is not known, and
 * `false` when it is wanted but has nothing to do yet: that would prove nothing.
 * `allowed`: it may be started now. `late`: that takes long, so show something else meanwhile.
 */
export function useSafeStart(
  use: Exclude<NativeUse, 'sound'> | false | null | undefined,
  onUnsafe: (why: Unsafe) => void,
) {
  return useGuarded(use, onUnsafe, decide)
}

/** The same for sounds. What waits for the first page to decide does not wait for these. */
export function useSafeSound(
  wanted: boolean | undefined,
  onUnsafe: (why: Unsafe) => void,
): boolean {
  return useGuarded(wanted === undefined ? wanted : wanted ? 'sound' : null, onUnsafe, noop).allowed
}

function useGuarded(
  use: NativeUse | false | null | undefined,
  onUnsafe: (why: Unsafe) => void,
  decide: () => void,
): { allowed: boolean; late: boolean } {
  const guarded = useAppInfo().platform === 'ps5'
  const [, again] = useState(0)
  useEffect(() => subscribe(() => again((n) => n + 1)), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, whoever asks
  useEffect(() => {
    if (use === undefined) return
    // Also where neither 3D nor sounds are wanted: `heldAtStart` is asked seconds later.
    if (guarded) void wasHeld()
    if (!use || !guarded || isClear(use)) return decide()
    let leave = () => {}
    let isWanted = true
    const left = new Promise<void>((done) => {
      leave = done
    })
    void begin(use, () => isWanted, left, onUnsafe)
    decide()
    return () => {
      isWanted = false
      // It never got to work, so the next time is its first again.
      if (!proved.has(use)) clear.delete(use)
      leave()
    }
  }, [use, guarded])

  if (!use) return { allowed: false, late: false }
  const allowed = !guarded || isClear(use)
  return { allowed, late: !allowed && overdue > 0 }
}
