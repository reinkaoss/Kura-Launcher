/** Game titles: how they are written, compared and looked up. */

/** `"Legend of Zelda, The - Ocarina of Time"` → `"The Legend of Zelda: Ocarina of Time"`. */
export function displayTitle(raw: string): string {
  const title = raw.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim()
  const m = /^(.+?), (The|A|An)( - .+)?$/.exec(title)
  return m ? `${m[2]} ${m[1]}${(m[3] ?? '').replace(' - ', ': ')}` : title
}

/** The way box-scan archives name files: `"Legend of Zelda, The - Ocarina of Time"`. */
export function archiveTitle(title: string): string {
  const [head = '', ...rest] = displayTitle(title).split(': ')
  const m = /^(The|A|An) (.+)$/.exec(head)
  const first = m ? `${m[2]}, ${m[1]}` : head
  return [first, ...rest].join(' - ').replace(/[&*/:`<>?\\|"]/g, '_')
}

/** How the names of most files in those archives end, the most wanted first. */
export const REGIONS = [' (USA)', ' (Europe)', ' (USA, Europe)', ' (World)', ' (Japan)', '']

/** Two spellings of one title give the same key. */
export function titleKey(title: string): string {
  return displayTitle(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** `X` is left alone: Mega Man X is not Mega Man 10. */
const ROMAN = [
  ...['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', '', 'xi', 'xii', 'xiii', 'xiv'],
  ...['xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'],
]

/**
 * Like `titleKey`, and also the same for `"Red Dead Redemption II"` and `"Red Dead
 * Redemption 2"`. Only for comparing: saved artwork is named by `titleKey`.
 */
export function gameKey(title: string): string {
  return titleKey(title).replace(/(?<= )[ivx]+(?= |$)/g, (numeral) => {
    const at = ROMAN.indexOf(numeral)
    return at < 0 ? numeral : String(at + 1)
  })
}

const EDITION =
  / (directors cut|remastered|definitive edition|complete edition|game of year edition|goty edition|enhanced edition|hd)$/

/** Names two games share, so that a later edition of the one is not the other. */
const SHARED = new Set(['call of duty modern warfare'])

/** The key of the game that `key` is a later edition of; `key` itself when it is none. */
export function withoutEdition(key: string): string {
  const first = key.replace(EDITION, '')
  return SHARED.has(first) ? key : first
}

/** Whether a store's name means this game, possibly in a later edition. */
export function sameGame(storeName: string, title: string): boolean {
  const [a, b] = [gameKey(storeName), gameKey(title)]
  return a === b || withoutEdition(a) === b
}

/** File name for a game's artwork; also used by `scripts/fetch-art.mjs`. */
export function artName(systemId: string, title: string): string {
  return `${systemId}-${titleKey(title).replace(/ /g, '-')}`
}

/** How wide a letter is drawn, as a part of the size of the type. */
function letterWidth(c: string): number {
  if (/[ijlI.,:;'’!|()[\] ]/.test(c)) return 0.28
  if (/[tfr-]/.test(c)) return 0.39
  if (/[sckvxyz]/.test(c)) return 0.51
  if (/[mwMW@%]/.test(c)) return 0.92
  if (/[bdghnopqu]/.test(c)) return 0.62
  return /[A-Z&]/.test(c) ? 0.66 : 0.57
}

/** About how wide a text is, in type of this `size`. */
export function textWidth(text: string, size: number): number {
  return [...text].reduce((sum, c) => sum + letterWidth(c) * size, 0)
}

/** The words on as many lines as they need. A word wider than a line has one to itself. */
function wrap(words: string[], width: number, size: number): string[] {
  const lines: string[] = []
  for (const word of words) {
    const last = lines.at(-1)
    if (last !== undefined && textWidth(`${last} ${word}`, size) <= width) {
      lines[lines.length - 1] = `${last} ${word}`
    } else lines.push(word)
  }
  return lines
}

/**
 * A title in at most `most` lines of `width` pixels, for type of this `size`. The lines
 * are about as long as each other, so that no word is left on its own below the rest.
 */
export function titleLines(title: string, width: number, size: number, most = 2): string[] {
  const words = title.split(/\s+/).filter(Boolean)
  const lines = wrap(words, width, size)
  if (lines.length > most) {
    // The rest goes on the last line, which the text itself then cuts short.
    return [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ')]
  }
  // After a colon is where a title breaks best, if both parts then fit.
  const colon = words.findIndex((word, i) => word.endsWith(':') && i < words.length - 1) + 1
  if (colon && lines.length > 1) {
    const [name, rest] = [words.slice(0, colon).join(' '), words.slice(colon).join(' ')]
    if (Math.max(textWidth(name, size), textWidth(rest, size)) <= width) return [name, rest]
  }
  let best = lines
  for (let room = width - size; best.length > 1 && room > width / 2; room -= size) {
    const next = wrap(words, room, size)
    if (next.length > best.length || next.some((line) => textWidth(line, size) > room)) break
    best = next
  }
  return best
}

/** Sorting asks for the same few titles again with every new picture. */
const sortKeys = new Map<string, string[]>()

function sortKey(title: string): string[] {
  let key = sortKeys.get(title)
  if (!key) {
    key = titleKey(title).split(/(\d+)/)
    sortKeys.set(title, key)
  }
  return key
}

/** Shelf order: ignores a leading article, and counts numbers as numbers. */
export function compareTitles(a: string, b: string): number {
  const [x, y] = [sortKey(a), sortKey(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p = '', q = ''] = [x[i], y[i]]
    if (p === q) continue
    const n = i % 2 ? Number(p || -1) - Number(q || -1) : 0
    return n || (p < q ? -1 : 1)
  }
  return 0
}
