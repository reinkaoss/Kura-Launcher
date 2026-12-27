import type { QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

/** After so many failures in a row, the rest is left for the next time the app is started. */
const MOST_FAILURES = 20

/**
 * Artwork look-ups of one kind, one at a time. The console runs one server function
 * at a time and each of these may take ten seconds, so with more of them under way
 * nothing could be saved for minutes.
 */
class LookUps {
  private busy = false
  private failures = 0
  private readonly failed = new Set<string>()
  private readonly listeners = new Set<() => void>()
  private round = 0
  /** When the next may start, for a site that wants to be asked slowly. */
  restsUntil = 0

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
    return !this.busy && this.failures < MOST_FAILURES && !this.failed.has(name)
  }

  run(name: string, look: () => Promise<void>): void {
    if (!this.mayAsk(name)) return
    this.busy = true
    look()
      .then(
        () => {
          this.failures = 0
        },
        () => {
          this.failures++
          this.failed.add(name)
        },
      )
      .finally(() => {
        this.busy = false
        this.round++
        for (const listener of this.listeners) listener()
      })
  }
}

type Kind = 'covers' | 'heroes' | 'logos'
const sessions = new WeakMap<QueryClient, Record<Kind, LookUps>>()

/** The look-ups of this session, whichever page asks. Draws again when one has ended. */
export function useLookUps(client: QueryClient, kind: Kind) {
  let session = sessions.get(client)
  if (!session) {
    session = { covers: new LookUps(), heroes: new LookUps(), logos: new LookUps() }
    sessions.set(client, session)
  }
  const lookUps = session[kind]
  return { lookUps, ended: useSyncExternalStore(lookUps.subscribe, lookUps.ended) }
}
