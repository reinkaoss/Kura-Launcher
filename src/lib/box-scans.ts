import type { SystemId } from './systems'

/** Those that the look-ups have a list of scanned boxes for, and mark such a scan by its name. */
export const MARKED: ReadonlySet<SystemId> = new Set(['ps5', 'ps4', 'switch', 'switch2'])

/** A scan of a printed box has the console's logo on it already. */
export const isScan = (cover: string | undefined) => cover?.includes('--box.') ?? false

/**
 * Whether a cover is known to be a picture and no scan of a box, though it may have the very
 * shape of one. A cover that someone picked, or one for an older console, may be either.
 */
export const isArt = (cover: string | undefined, system: SystemId) =>
  MARKED.has(system) && /^data:\/\/covers\/(?!own-)/.test(cover ?? '') && !isScan(cover)
