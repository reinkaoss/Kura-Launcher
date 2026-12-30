import { z } from 'zod'

/** Raised when a source is added, so that old misses are asked again. */
export const ART_SOURCES = 8

/** Wide pictures and logos looked for online, by artwork name. */
export const heroesSchema = z.record(
  z.string(),
  z.object({
    /** The wide picture; `null` when nobody has one. */
    file: z.string().nullable(),
    /** The game's name as its box draws it; `null` when nobody has one. */
    logo: z.string().nullable().default(null),
    /** Whether the wide picture has that name in it; left out when it was saved too long ago. */
    titled: z.boolean().optional(),
    /** Whether SteamGridDB was asked too, which takes a key. */
    keyed: z.boolean(),
    /** `ART_SOURCES` when this was looked for; `0` when one of the sources was down. */
    sources: z.number().default(1),
  }),
)
export type Heroes = z.infer<typeof heroesSchema>

/** Ends the name of a logo that is all in black. */
export const INK = '--ink'
/** Whether this logo needs the colour of the text to be seen on a dark background. */
export const isInk = (file: string) => file.endsWith(`${INK}.png`)

/** False when asking again could still turn up a picture. */
export function isSettled(hero: Heroes[string], key: string): boolean {
  // Sources added since may have what was missing.
  if (hero.sources < ART_SOURCES && (hero.file === null || hero.logo === null)) return false
  return (hero.file !== null && hero.logo !== null) || hero.keyed || key === ''
}
