import { z } from 'zod'
import { SYSTEM_IDS } from './systems'

/** Raised when better texts are made of the same answers, so that games are asked about again. */
export const FACT_RULES = 2

/** What was found out online about games, by artwork name. */
export const factsSchema = z.record(
  z.string(),
  z.object({
    /** The system a package is really from, when that is not the one it was listed under. */
    system: z.enum(SYSTEM_IDS).nullable(),
    /** One line about it; `null` when nobody has one, or when it was not needed. */
    about: z.string().nullable(),
    /** Two or three sentences. */
    story: z.string().nullable(),
    /** `FACT_RULES` when it was asked for. */
    rules: z.number().default(1),
  }),
)
export type Facts = z.infer<typeof factsSchema>
export type Fact = Facts[string]

/** Cut between two words, for the room there is. */
export function shorten(text: string, most: number): string {
  if (text.length <= most) return text
  const cut = text.slice(0, most)
  // Whole sentences read best, unless all that is left is a word or two.
  const sentence = [...cut.matchAll(/[.!?](?=\s)/g)].at(-1)?.index ?? 0
  if (sentence >= most / 4) return cut.slice(0, sentence + 1)
  // Next best is the end of a part of one, which then reads as a whole.
  const part = [...cut.matchAll(/[,;](?=\s)/g)].at(-1)?.index ?? 0
  if (part >= most / 2) return `${cut.slice(0, part)}.`
  return `${cut.replace(/\s+\S*$/, '').replace(/[\s,;:&–-]+$/, '')}…`
}
