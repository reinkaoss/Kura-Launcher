import { app } from '@prosperokit/native/client'
import type { QueryClient } from '@tanstack/react-query'
import { freeLookUps, holdLookUps } from './look-ups'
import { isStarting, startGoesOn, startIsOver } from './safe-start'

/** When only the place on the shelf is still being saved. It is no great loss. */
const PLACE_MS = 3000
/** A change, or the marker, may be waiting behind an artwork look-up of up to ten seconds. */
const CHANGE_MS = 12_000

/** Resolves when no change is waiting to be saved any more, whichever page made it. */
async function allSaved(client: QueryClient): Promise<void> {
  if (!client.isMutating()) return
  await new Promise<void>((done) => {
    const stop = client.getMutationCache().subscribe(() => {
      if (client.isMutating()) return
      stop()
      done()
    })
  })
}

/**
 * Call before this app is closed, by itself or by websrv. That would cut short what is still
 * being saved, and leave the marker of a start behind that looks like a crash. `last` saves
 * the place on the shelf. Always resolves, after twelve seconds at most. Call `stay` when the
 * app stays open after all.
 */
export async function readyToLeave(
  client: QueryClient,
  last: () => Promise<unknown>,
): Promise<void> {
  holdLookUps(client)
  const patience = client.isMutating() || isStarting() ? CHANGE_MS : PLACE_MS
  const done = Promise.all([last().then(() => allSaved(client)), startIsOver()])
  await Promise.race([
    done.catch((e) => console.warn('leave:', e)),
    new Promise((late) => setTimeout(late, patience)),
  ])
}

/** Lets everything go on that `readyToLeave` has stopped. */
export function stay(client: QueryClient): void {
  freeLookUps(client)
  startGoesOn()
}

/** Closes this app, and the console shows its own home screen again. */
export const leave = () => app.exit()
