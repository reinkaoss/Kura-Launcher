const WHY = 'Asked too often'

/** A site is there, but wants to be asked less often. */
export class Busy extends Error {
  constructor(where: string) {
    super(`${WHY}: ${where}`)
  }
}

/** By its text, as that is what is left of an error on its way from the server. */
export const isBusy = (e: unknown) => e instanceof Error && e.message.startsWith(WHY)
