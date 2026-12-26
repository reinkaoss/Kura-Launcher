import { z } from 'zod'

export const profileSchema = z.object({
  name: z.string(),
  /** A picture; without one the first letter of the name is shown. */
  avatar: z.string().optional(),
})

/** Whoever is signed in on the console. */
export type Profile = z.infer<typeof profileSchema>

/** For a console that does not say who is signed in. */
export const FALLBACK_NAME = 'Player'

/** The longest name of your own, as the settings allow. */
export const PROFILE_NAME_LENGTH = 20

/** What to save after a name was typed. An empty one, or the console's own, puts that back. */
export function chosenName(typed: string, own: Profile | null | undefined): string {
  const name = typed.trim().slice(0, PROFILE_NAME_LENGTH).trim()
  return name === (own?.name || FALLBACK_NAME) ? '' : name
}
