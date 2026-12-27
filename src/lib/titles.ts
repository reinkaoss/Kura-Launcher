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
