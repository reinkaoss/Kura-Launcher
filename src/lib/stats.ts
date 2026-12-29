import { z } from 'zod'

/** What the console knows about one game. Whatever it does not say is left out. */
export const statsSchema = z.object({
  /** Seconds played on this console. */
  playSeconds: z.number().nonnegative().optional(),
  /** When it was last played, in Unix milliseconds. */
  lastPlayed: z.number().optional(),
  /** `platinum` to `bronze` are the ones earned, so together they are `earned`. */
  trophies: z
    .object({
      earned: z.number(),
      total: z.number(),
      platinum: z.number(),
      gold: z.number(),
      silver: z.number(),
      bronze: z.number(),
      /** What there is of each grade; not known of a list that was read by an older version. */
      totals: z
        .object({
          platinum: z.number(),
          gold: z.number(),
          silver: z.number(),
          bronze: z.number(),
        })
        .optional(),
    })
    .optional(),
})
export type Stats = z.infer<typeof statsSchema>
export type Trophies = NonNullable<Stats['trophies']>
/** A number of trophies of each grade. */
export type Grades = Pick<Trophies, 'platinum' | 'gold' | 'silver' | 'bronze'>

/** By title ID. */
export const allStatsSchema = z.record(z.string(), statsSchema)
export type AllStats = z.infer<typeof allStatsSchema>

/** `2 h 14 min`, `45 min` or `Under a minute`. */
export function playTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return 'Under a minute'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ')
}

/** `86 h played`, `45 min played`; nothing for a game that was only looked at. */
export function played(seconds: number): string | undefined {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return undefined
  return minutes < 60 ? `${minutes} min played` : `${Math.floor(minutes / 60)} h played`
}

/** `Today`, `Yesterday`, `3 days ago`, and from a week on the date. By the clock on the wall. */
export function lastPlayed(ms: number, now: number): string {
  const then = new Date(ms)
  const today = new Date(now)
  // Counted from midnight to midnight, in a calendar where every day has 24 hours.
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  const days = day(today) - day(then)
  if (days < 1) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(then.getDate())}/${two(then.getMonth() + 1)}/${then.getFullYear()}`
}

const points = (g: Grades) => g.bronze * 15 + g.silver * 30 + g.gold * 90

/**
 * How far along the trophies are, in whole percent; 100 only when none is
 * missing. With `totals`, what there is of each grade, trophies count by their
 * worth the way the console does it, where the platinum adds nothing. Without,
 * every trophy counts the same.
 */
export function progress(trophies: Trophies, totals?: Grades): number {
  const all = totals ? points(totals) : trophies.total
  const have = totals ? points(trophies) : trophies.earned
  return all > 0 ? Math.min(100, Math.floor((have * 100) / all)) : 0
}
