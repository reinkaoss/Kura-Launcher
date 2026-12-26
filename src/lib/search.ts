/** Finding a game by what the player types, however it is spelled. */
import type { Game } from './games'
import { findSystem, SYSTEM_IDS, type SystemId, system } from './systems'
import { displayTitle, titleKey } from './titles'

const ROMAN = 'i ii iii iv v vi vii viii ix x xi xii xiii xiv xv xvi xvii xviii xix xx'.split(' ')
const DIGITS = new Map(ROMAN.map((numeral, i) => [numeral, String(i + 1)]))

const digits = (word: string) => DIGITS.get(word) ?? word
const joined = (words: string[]) => words.join('')
/** Each word, also run together with the next: "Spider-Man" may be typed as one. */
const paired = (words: string[]) =>
  words.flatMap((word, i) => [word, joined(words.slice(i, i + 2))])

/** How well a title fits; a lower number stands further to the front. */
const EXACT = 0
/** The same but for how its number is written: "Mega Man X" is not "Mega Man 10". */
const RENUMBERED = 1
const PREFIX = 2
const WORD_PREFIX = 3
const SUBSTRING = 4
const SYSTEM = 5
const NONE = 6

/** Whether a word of the title, or the number it stands for, begins with a typed one. */
const begins = (typed: string, word: string) =>
  word.startsWith(typed) || digits(word) === digits(typed)

/** Whether one letter added, left out, changed or swapped with the next makes these the same. */
function oneSlip(a: string, b: string): boolean {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

/** A short word is too easily another word, so only longer ones may hold a typo. */
const resembles = (typed: string, word: string) =>
  begins(typed, word) || (typed.length >= 5 && oneSlip(typed, word))

/** Both are words without articles. Spaces do not count: "spiderman" is "Spider-Man". */
function rankTitle(typed: string[], title: string[]): number {
  const run = joined(typed)
  if (joined(title) === run) return EXACT
  const numbered = title.map(digits)
  const wanted = typed.map(digits)
  if (joined(numbered) === joined(wanted)) return RENUMBERED
  if (joined(title).startsWith(run) || wanted.every((w, i) => w === numbered[i])) return PREFIX
  if (
    title.some((_, i) => joined(title.slice(i)).startsWith(run)) ||
    typed.every((t) => paired(title).some((word) => begins(t, word)))
  ) {
    return WORD_PREFIX
  }
  // One letter is somewhere in almost every title.
  return run.length > 1 && title.join(' ').includes(typed.join(' ')) ? SUBSTRING : NONE
}

/** With what its boxes say: a Vita is a "PS Vita" there. */
const namesOf = (id: SystemId) => [id, system(id).short, system(id).name, system(id).case.label]

/**
 * The systems a text names: "ps4" is one of them, "switch" is both. Only when it
 * is the whole name of one, or "super" would bring every Super Nintendo game.
 */
function systemsNamed(text: string): SystemId[] {
  if (!findSystem(text)) return []
  const run = joined(titleKey(text).split(' '))
  return SYSTEM_IDS.filter((id) =>
    namesOf(id).some((name) => {
      const words = titleKey(name).split(' ')
      return words.some((_, i) => joined(words.slice(0, i + 1)) === run)
    }),
  )
}

/**
 * The games a text means, best first, in shelf order where they fit equally well.
 * Without a text, all of them. Titles that only fit together with the name of
 * their system ("mario n64"), and then typos, are for when nothing else does.
 */
export function searchGames(games: Game[], text: string): Game[] {
  const bare = titleKey(text)
  // Articles are ignored, unless they are all there is.
  const typed = (bare || text.trim().toLowerCase()).split(/\s+/).filter(Boolean)
  if (typed.length === 0) return games
  const wordsOf = (title: string) =>
    (bare ? titleKey(title) : displayTitle(title).toLowerCase()).split(' ')

  const named = new Set(systemsNamed(text))
  const known = games.map((game) => ({ game, title: wordsOf(game.title) }))
  const fits = known
    .map(({ game, title }) => ({
      game,
      rank: Math.min(rankTitle(typed, title), named.has(game.system) ? SYSTEM : NONE),
    }))
    .filter(({ rank }) => rank < NONE)
  if (fits.length > 0) return fits.sort((a, b) => a.rank - b.rank).map(({ game }) => game)

  const withSystem = known.map(({ game, title }) => ({
    game,
    words: [title, ...namesOf(game.system).map((name) => titleKey(name).split(' '))].flatMap(
      paired,
    ),
  }))
  const near = (same: typeof begins) =>
    withSystem
      .filter(({ words }) => typed.every((t) => words.some((word) => same(t, word))))
      .map(({ game }) => game)
  const mixed = near(begins)
  return mixed.length > 0 ? mixed : near(resembles)
}
