const WHY = 'Asked too often'

/** A site is there, but wants to be asked less often. */
export class Busy extends Error {
  constructor(where: string) {
    super(`${WHY}: ${where}`)
  }
}

/** By their text, as that is what is left of an error on its way from the server. */
export const isBusy = (e: unknown) => e instanceof Error && e.message.startsWith(WHY)

const OFFLINE = 'Looking for artwork online is off'

/** Going online is switched off in Settings. */
export class Offline extends Error {
  constructor() {
    super(`${OFFLINE} in Settings.`)
  }
}
export const isOffline = (e: unknown) => e instanceof Error && e.message.startsWith(OFFLINE)
