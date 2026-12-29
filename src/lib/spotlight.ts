import type { Game } from './games'
import { lastPlayed, playTime, type Stats } from './stats'
import { isTile } from './systems'

/** A game to show on the whole screen, and why it is worth a look. */
export interface Page {
  game: Game
  title: string
  text?: string
}

const DAY = 86_400_000
/** Days after which a game counts as left behind. */
const LONG = 45
/** Seconds within which it has only just been begun. */
const BRIEF = 12 * 3600
/** Each has a picture as large as the screen. */
const MOST = 12

type Reason = 'one' | 'since' | 'done' | 'most' | 'brief' | 'on' | 'never' | 'plain'

/** What there is to say about a game. `most`: no other one was played longer. */
function reasonFor(
  { about }: Game,
  stats: Stats | undefined,
  most: boolean,
  now: number,
): [Reason, title: string, text?: string] {
  if (!stats) return ['plain', 'How about this one?', about]
  const { playSeconds = 0, lastPlayed: when, trophies } = stats
  // Trophies may have been earned on another console, which kept the time to itself.
  const time = playSeconds ? playTime(playSeconds) : undefined
  const last = when === undefined ? '' : ` Last played: ${lastPlayed(when, now)}.`
  if (trophies?.total && trophies.earned === trophies.total)
    return [
      'done',
      'All trophies earned',
      `${trophies.total} of them${time ? `, in ${time}` : ''}.`,
    ]
  if (trophies && trophies.total - trophies.earned === 1)
    return [
      'one',
      'One trophy to go',
      `${trophies.earned} of ${trophies.total}${time ? ` after ${time}` : ''}.`,
    ]
  if (!time)
    return when === undefined && !trophies?.earned
      ? ['never', 'Not started yet', about]
      : ['plain', 'How about this one?', about]
  if (most) return ['most', 'Your most played game', `${time} so far.${last}`]
  if (when !== undefined && now - when > LONG * DAY)
    return ['since', 'It has been a while', `${time} so far.${last}`]
  if (playSeconds <= BRIEF) return ['brief', 'Only just begun', `${time} so far.${last}`]
  return ['on', 'Pick up where you left off', `${time} so far.${last}`]
}

/**
 * What cinema mode goes through: first the game it was opened on, then others with a picture.
 * Two in a row have the same reason only when there is no other one left.
 */
export function spotlight(
  first: Game,
  games: readonly Game[],
  statsOf: (game: Game) => Stats | undefined,
  now: number,
): Page[] {
  const seconds = (game: Game) => statsOf(game)?.playSeconds ?? 0
  const most = games.reduce((a, b) => (seconds(b) > seconds(a) ? b : a), first)
  const entry = (game: Game) => {
    const stats = isTile(game.system) ? undefined : statsOf(game)
    const [reason, title, text] = reasonFor(game, stats, game === most && games.length > 3, now)
    return { reason, page: { game, title, text } }
  }
  const start = entry(first)
  const left = games
    .filter((g) => g.id !== first.id && g.hero && !g.hidden && !isTile(g.system))
    .map(entry)
  const pages = [start.page]
  let { reason } = start
  while (left.length && pages.length < MOST) {
    const other = left.findIndex((e) => e.reason !== reason)
    const [next] = left.splice(Math.max(0, other), 1)
    if (!next) break
    pages.push(next.page)
    reason = next.reason
  }
  return pages
}
