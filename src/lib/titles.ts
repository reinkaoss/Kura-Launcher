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

const EDITION =
  / (directors cut|remastered|definitive edition|complete edition|game of year edition|goty edition|enhanced edition|hd)$/

/** Whether a store's name means this game, possibly in a later edition. */
export function sameGame(storeName: string, title: string): boolean {
  const [a, b] = [titleKey(storeName), titleKey(title)]
  return a === b || a.replace(EDITION, '') === b
}

/** File name for a game's artwork; also used by `scripts/fetch-art.mjs`. */
export function artName(systemId: string, title: string): string {
  return `${systemId}-${titleKey(title).replace(/ /g, '-')}`
}

/** Shelf order: ignores a leading article, and counts numbers as numbers. */
export function compareTitles(a: string, b: string): number {
  const parts = (s: string) => titleKey(s).split(/(\d+)/)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p = '', q = ''] = [x[i], y[i]]
    if (p === q) continue
    const n = i % 2 ? Number(p || -1) - Number(q || -1) : 0
    return n || (p < q ? -1 : 1)
  }
  return 0
}
