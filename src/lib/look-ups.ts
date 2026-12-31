import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { isBusy, isOffline } from './busy'
import { isStarting, startEnded } from './safe-start'

/** How long one is put off for a site that was asked too often. */
const LATER_MS = 40_000
/** How often one look-up is put off before it is left alone for this session. */
const MOST_DELAYS = 3

/** After so many failures in a row, the rest is left for the next time the app is started. */
const MOST_FAILURES = 20

/** Those of all kinds, one after the other. */
class Line {
  private readonly waiting: (() => Promise<void>)[] = []
  private going = false
  private held: Promise<void> | undefined
  private release = () => {}

  hold(): void {
    this.held ??= new Promise((done) => {
      this.release = done
    })
  }

  free(): void {
    this.held = undefined
    this.release()
  }

  /** `first`: ahead of those that wait, for one that somebody is looking at. */
  run<T>(look: () => Promise<T>, first = false): Promise<T> {
    return new Promise((done, failed) => {
      const turn = async () => look().then(done, failed)
      if (first) this.waiting.unshift(turn)
      else this.waiting.push(turn)
      void this.work()
    })
  }

  private async work(): Promise<void> {
    if (this.going) return
    this.going = true
    while (this.waiting.length > 0) {
      // Each may have come up while the one before it was going on.
      if (this.held) await this.held
      else if (isStarting()) await startEnded()
      else await this.waiting.shift()?.()
    }
    this.going = false
  }
}

/**
 * Artwork look-ups of one kind, one at a time, and in line with those of the other kinds. The
 * console runs one server function at a time and each of these may take ten seconds, so with
 * more of them under way nothing could be saved for minutes.
 */
class LookUps {
  private busy = false
  private failures = 0
  private readonly failed = new Set<string>()
  private readonly delays = new Map<string, { until: number; times: number }>()
  private readonly listeners = new Set<() => void>()
  private round = 0
  /** When the next may start, for a site that wants to be asked slowly. */
  restsUntil = 0

  constructor(
    private readonly line: Line,
    private readonly mostFailures = MOST_FAILURES,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Another number each time a look-up has ended, and the next may start. */
  ended = () => this.round

  /** Whether this one may be started now. One that failed is not tried again this session. */
  mayAsk(name: string): boolean {
    const until = this.delays.get(name)?.until ?? 0
    return (
      !this.busy &&
      this.failures < this.mostFailures &&
      !this.failed.has(name) &&
      Date.now() >= until
    )
  }

  /** Lets this one wait, for a site that is asked too often. The others go on. */
  delay(name: string): void {
    const times = (this.delays.get(name)?.times ?? 0) + 1
    if (times > MOST_DELAYS) this.failed.add(name)
    this.delays.set(name, { until: Date.now() + LATER_MS, times })
    setTimeout(this.tell, LATER_MS)
  }

  /** There is nothing to be found for this one, so it is not asked for again this session. */
  forget(name: string): void {
    this.failed.add(name)
  }

  private tell = () => {
    this.round++
    for (const listener of this.listeners) listener()
  }

  run(name: string, look: () => Promise<void>): void {
    if (!this.mayAsk(name)) return
    this.busy = true
    this.line
      .run(look)
      .then(
        () => {
          this.failures = 0
        },
        (e: unknown) => {
          if (isBusy(e)) {
            this.delay(name)
            return
          }
          // Switched off while it waited. It is asked for again once that is switched on.
          if (isOffline(e)) return
          this.failures++
          this.failed.add(name)
        },
      )
      .finally(() => {
        this.busy = false
        this.tell()
      })
  }
}

type Kind = 'covers' | 'heroes' | 'logos' | 'icons' | 'scenes'
type Session = Record<Kind, LookUps> & { line: Line }
const sessions = new WeakMap<QueryClient, Session>()

function sessionOf(client: QueryClient): Session {
  let session = sessions.get(client)
  if (!session) {
    const line = new Line()
    session = {
      line,
      covers: new LookUps(line),
      heroes: new LookUps(line),
      logos: new LookUps(line),
      // From the console itself. When it does not answer, it is not to be bothered.
      icons: new LookUps(line, 3),
      scenes: new LookUps(line, 3),
    }
    sessions.set(client, session)
  }
  return session
}

/** Lets no other look-up start, so that what is being saved has to wait for one at most. */
export const holdLookUps = (client: QueryClient) => sessionOf(client).line.hold()
export const freeLookUps = (client: QueryClient) => sessionOf(client).line.free()

/** A look-up that somebody waits for: the next to start, and like the others never beside one. */
export const lookNow = <T>(client: QueryClient, look: () => Promise<T>) =>
  sessionOf(client).line.run(look, true)

/**
 * One that nobody waits for: after those that wait, and like them never beside one, never while
 * the marker of a start is there, and not once the app is closing.
 */
export const lookLater = <T>(client: QueryClient, look: () => Promise<T>) =>
  sessionOf(client).line.run(look)

/** The look-ups of this session, whichever page asks. Draws again when one has ended. */
export function useLookUps(client: QueryClient, kind: Kind) {
  const lookUps = sessionOf(client)[kind]
  return { lookUps, ended: useSyncExternalStore(lookUps.subscribe, lookUps.ended) }
}
