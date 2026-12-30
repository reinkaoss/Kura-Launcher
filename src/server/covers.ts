import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { MARKED } from '../lib/box-scans'
import { Busy, Offline } from '../lib/busy'
import { ART_SOURCES, type Heroes, heroesSchema, INK, isSettled } from '../lib/heroes'
import { SYSTEM_IDS, type SystemId, system } from '../lib/systems'
import { archiveTitle, artName, gameKey, REGIONS, sameGame, withoutEdition } from '../lib/titles'
import archiveIndex from './archive-names.json?raw'
import boxIndex from './box-scans.json?raw'
import { inTurn, readCache, writeJson } from './files'
import { fs, http, mayAskSony, mayGoOnline } from './gate'
import { imageType, isClear, isDrawable } from './pictures'

const FOLDER = 'data://covers'
/** What was looked for: a file, or `null` when nobody has it. */
const INDEX = 'data://covers.json'
const indexSchema = z.record(z.string(), z.string().nullable())
/** Reserved entry of the index: the list of sources its misses were made with. */
const MARK = '#sources'
const HEROES = 'data://heroes.json'

export const query = z.object({ system: z.enum(SYSTEM_IDS), title: z.string().min(1).max(300) })

export interface CoverChoice {
  url: string
  /** Smaller copy for the picker. */
  preview: string
  source: 'Box scan' | 'Steam' | 'PlayStation Store' | 'Nintendo' | 'SteamGridDB'
}

interface Found {
  url: string
  body: Uint8Array
  /** All in black, so it has to be given another colour on a dark background. */
  ink?: boolean
  /** A wide picture with the game's logo in it. */
  titled?: boolean
}

/** Where pictures are asked for without a key. */
type Source =
  | 'scan'
  | 'steam'
  | 'playstation'
  | 'product'
  | 'nintendo'
  | 'wikipedia'
  | 'commons'
  | 'logos'
export type Look<T> = [Source, () => Promise<T | null>]

/** The longest wait for one answer. */
const ANSWER_MS = 4000
/**
 * The longest one look-up may take. The console runs one server function at a time,
 * so nothing can be saved or read while a game's artwork is looked for.
 */
const LOOK_UP_MS = 10_000
let lookUpEnds = 0

export function startLookUp(): void {
  lookUpEnds = Date.now() + LOOK_UP_MS
}

/** The only way out to the network: never waits past the end of the look-up. */
async function request(url: string, headers?: Record<string, string>) {
  const left = lookUpEnds - Date.now()
  if (left <= 0) throw new Error(`No time left to ask: ${url}`)
  const site = url.split('/')[2] ?? ''
  if (!isResting(site)) {
    const res = await http.request({ url, headers, timeoutMs: Math.min(ANSWER_MS, left) })
    if (res.status !== 429) return res
    resting.set(site, Date.now() + REST_MS)
  }
  throw new Busy(url)
}

/**
 * Sources that could not be reached since the app started. Many consoles block
 * some of them, and each try costs a full timeout.
 */
const down = new Set<Source>()

/** How long a site is left alone after it said that it was asked too often. */
const REST_MS = 30_000
/** Until when, by the name of the site. */
const resting = new Map<string, number>()
const isResting = (site: string) => Date.now() < (resting.get(site) ?? 0)
/** Whether what is missing may be with a site that was asked too often. */
export const isAnyResting = () => [...resting.keys()].some(isResting)

/**
 * Asks one source; `undefined` when it could not say. One that cannot be reached is left
 * alone for this session, unless `again`.
 */
export async function ask<T>(
  [source, look]: Look<T>,
  again = false,
): Promise<T | null | undefined> {
  if (down.has(source) && !again) return undefined
  try {
    const found = await look()
    down.delete(source)
    return found
  } catch (e) {
    console.warn(`covers: nothing from ${source}`, e)
    // Out of time says nothing about the source, and one that is busy is there.
    if (Date.now() < lookUpEnds && !(e instanceof Busy)) down.add(source)
    return undefined
  }
}

/** Those of `looks` that may be asked from here. */
async function allowed<T>(looks: Look<T>[]): Promise<Look<T>[]> {
  if (await mayAskSony()) return looks
  return looks.filter(([source]) => source !== 'playstation' && source !== 'product')
}

/** The first source that has it. When none has, `unanswered` counts those that could not say. */
async function firstOf<T>(looks: Look<T>[]) {
  let unanswered = 0
  for (const look of looks) {
    const found = await ask(look)
    if (found) return { found, unanswered: 0 }
    if (found === undefined) unanswered++
  }
  return { found: null, unanswered }
}

/**
 * Rejects when look-ups are switched off. Before any source is asked: a refusal would
 * count as a source that is down, and it would stay so after they are switched on.
 */
export async function mustBeOnline(): Promise<void> {
  if (!(await mayGoOnline())) throw new Offline()
}

const offline = () => new Error('No source of artwork can be reached: offline, or blocked.')

/** Forgets which sources were down and what they said: a new session, for the tests. */
export function resetSources(): void {
  down.clear()
  steamApps.clear()
  storeGames.clear()
  productArt.clear()
  eshopGames.clear()
  logoPages.clear()
  resting.clear()
}

/** The text of a page; `null` when there is no such page. Throws when there was no proper answer. */
async function pageText(url: string): Promise<string | null> {
  const res = await request(url)
  // Refused, or too slow: that is about the asker. Any other of these is about the question.
  const refused = [401, 403, 408].includes(res.status)
  if (res.status >= 400 && res.status < 500 && !refused) return null
  if (res.status < 200 || res.status >= 300) throw new Error(`Answered ${res.status}: ${url}`)
  return new TextDecoder().decode(res.body)
}

/** What a search answered; `null` when it has no such page. */
export async function answer(url: string): Promise<unknown> {
  const text = await pageText(url)
  return text === null ? null : JSON.parse(text)
}

/** The entries for this console first. */
function preferring<T>(list: T[], here: (entry: T) => boolean): T[] {
  return [...list.filter(here), ...list.filter((entry) => !here(entry))]
}

/** `null` when there is no such file; throws when the network or the site is down. */
export async function download(url: string) {
  const res = await request(url)
  // Busy or broken says nothing about the file.
  if (res.status >= 500) throw new Error(`Answered ${res.status}: ${url}`)
  return res.status >= 200 && res.status < 300 ? res.body : null
}

/** The first of these pictures that is there and that the console can draw. */
async function firstPicture(urls: Iterable<string>): Promise<Found | null> {
  for (const url of urls) {
    const body = await download(url)
    if (body && isDrawable(body)) return { url, body }
  }
  return null
}

/** Written by `scripts/box-scans.mjs`: titles and paths only, never pictures. */
const boxIndexSchema = z.partialRecord(
  z.enum(SYSTEM_IDS),
  z.object({ from: z.string(), covers: z.record(z.string(), z.string()) }),
)
/** Pictures by system and by the key of the title. */
let boxScans: Map<string, Map<string, string>> | undefined

/** Read when first needed: it is long, and this file is loaded where it is never used. */
function readBoxScans() {
  const index = boxIndexSchema.parse(JSON.parse(boxIndex))
  return new Map(
    Object.entries(index).map(([id, { from, covers }]) => {
      const scans = Object.entries(covers).map(([name, path]): [string, string] => [
        gameKey(name),
        from + path,
      ])
      const editions = scans.map(([key, url]): [string, string] => [withoutEdition(key), url])
      // Last in wins: a game's own box over that of a later edition.
      return [id, new Map([...editions, ...scans])]
    }),
  )
}

const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/'

/** A drawing on Wikimedia Commons as a PNG, in one of the few widths it is made in. */
export function commonsPicture(path: string, width = 500): string {
  const name = path.split('/').at(-1) ?? ''
  return `${COMMONS}thumb/${path}/${width}px-${name}${/\.svg$/i.test(name) ? '.png' : ''}`
}

const wikidata = z.object({
  entities: z.record(
    z.string(),
    z.object({
      claims: z
        .record(
          z.string(),
          z.array(
            z.object({
              mainsnak: z.object({ datavalue: z.object({ value: z.unknown() }).optional() }),
            }),
          ),
        )
        .optional(),
    }),
  ),
})
/** What Wikidata calls a logo, and the consoles a game is for. */
const LOGO_CLAIM = 'P154'
const PLATFORM_CLAIM = 'P400'

const commonsFile = z.object({
  query: z.object({
    pages: z.record(
      z.string(),
      z.object({
        imageinfo: z
          .array(z.object({ url: z.string(), thumburl: z.string().optional() }))
          .optional(),
      }),
    ),
  }),
})

/** Whether everything in a drawing is black, or nearly: also what has no colour set. */
export function isBlack(svg: string): boolean {
  const colours = svg.matchAll(
    /(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[\da-f]{3,6}\b|rgb\([^)]*\)|url\(|[a-z]+)/gi,
  )
  return [...colours].every(([, colour = '']) => {
    const name = colour.toLowerCase()
    if (['none', 'black', 'currentcolor', 'inherit', 'evenodd', 'nonzero'].includes(name)) {
      return true
    }
    if (!name.startsWith('#')) return false
    const digits = name.slice(1)
    const parts = digits.length === 3 ? [...digits].map((d) => d + d) : digits.match(/../g)
    return (parts ?? []).every((part) => Number.parseInt(part, 16) < 0x50)
  })
}

/** A game's logo from Wikimedia Commons, where its entry in Wikidata names one. */
async function fromCommons(title: string): Promise<Found | null> {
  const pages = joined(pageNames(title, '(video game)'))
  const found = await answer(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&sites=enwiki&redirects=yes&props=claims&titles=${pages}`,
  )
  const entries = Object.values(found === null ? {} : wikidata.parse(found).entities)
  const names = entries
    .filter((entry) => entry.claims?.[PLATFORM_CLAIM])
    .flatMap((entry) => entry.claims?.[LOGO_CLAIM] ?? [])
    .flatMap(({ mainsnak }) => mainsnak.datavalue?.value ?? [])
    // A JPEG has no clear background.
    .filter((name) => typeof name === 'string' && /\.(svg|png)$/i.test(name))
  const [name] = preferring(names as string[], (n) => !/japan/i.test(n))
  if (!name) return null
  const about = await answer(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url&iiurlwidth=500&titles=${encodeURIComponent(`File:${name}`)}`,
  )
  const [file] = Object.values(about === null ? {} : commonsFile.parse(about).query.pages)
  const picture = file?.imageinfo?.[0]
  if (!picture) return null
  const logo = await firstPicture([picture.thumburl ?? picture.url])
  if (!logo || !/\.svg$/i.test(name)) return logo
  const drawing = await download(picture.url)
  return { ...logo, ink: drawing !== null && isBlack(new TextDecoder().decode(drawing)) }
}

/** Whether a page is about this one game, and not about a series, or what else has its name. */
export function isGamePage(page: string, about: string | undefined, title: string): boolean {
  return sameGame(page.replace(/ \([^)]*\)$/, ''), title) && /\bvideo game$/i.test(about ?? '')
}

/** Words that a title has in small letters, unless it begins with them. */
const SMALL = /(?<=[^:] )(?:A|An|And|At|By|For|From|In|Of|On|Or|The|To|With)(?= )/g

/** The names a page about this game may have, for a question to Wikipedia or Wikidata. */
function pageNames(title: string, kind: string): string[] {
  // A console lists some games all in capitals, and there a page is not found by those.
  const proper = /[a-z]/.test(title)
    ? title
    : title
        .toLowerCase()
        .replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (c) => c.toUpperCase())
        .replace(SMALL, (word) => word.toLowerCase())
  return [...new Set([`${proper} ${kind}`, title, proper])]
}
const joined = (names: string[]) => names.map(encodeURIComponent).join('%7C')

/**
 * The Wikipedias that show a game's logo at the top of its page, where the English one has its
 * box, and what they add to a title that something else has too.
 */
const LOGO_PAGES = { fr: '(jeu vidéo)', de: '(Computerspiel)' }
type Language = keyof typeof LOGO_PAGES
/** As many games fit in one question, which has room for 50 names. */
const MOST_GAMES = 16

const links = z.array(z.object({ from: z.string(), to: z.string() })).optional()
const leadPictures = z.object({
  query: z
    .object({
      normalized: links,
      redirects: links,
      pages: z.record(
        z.string(),
        z.object({
          title: z.string(),
          pageimage: z.string().optional(),
          thumbnail: z.object({ source: z.string() }).optional(),
        }),
      ),
    })
    .optional(),
})

/** Whether the file at the top of a page is the logo of this very game, by its name. */
export function isLogoOf(title: string, page: string, file: string): boolean {
  const name = file.replace(/\.\w+$/, '').replace(/_/g, ' ')
  // A JPEG has no clear background, and a name in another language is no help.
  if (!/\.(svg|png)$/i.test(file) || /\bfr\b/i.test(name)) return false
  const words = gameKey(name).split(' ')
  const wanted = gameKey(title)
  if (!/logo|wordmark/i.test(name) && gameKey(name) !== wanted) return false
  // The page of another edition has another logo.
  return (
    sameGame(page.replace(/ \([^)]*\)$/, ''), title) ||
    wanted.split(' ').every((word) => words.includes(word))
  )
}

/** The addresses of logos, by language and title; `null` when the page has none. */
const logoPages = new Map<string, string | null>()

/** Asks about several games at once: Wikipedia counts the questions. */
async function readLogoPages(language: Language, titles: string[]): Promise<void> {
  const names = (title: string) => pageNames(title, LOGO_PAGES[language])
  const found = await answer(
    `https://${language}.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=name%7Cthumbnail&pithumbsize=500&pilicense=any&pilimit=50&titles=${joined(titles.flatMap(names))}`,
  )
  const {
    normalized = [],
    redirects = [],
    pages = {},
  } = (found ? leadPictures.parse(found).query : null) ?? {}
  const pageOf = (name: string) => {
    let to = name
    for (const list of [normalized, redirects]) to = list.find((l) => l.from === to)?.to ?? to
    return Object.values(pages).find((page) => page.title === to)
  }
  for (const title of titles) {
    const page = names(title)
      .map(pageOf)
      .find((p) => p?.pageimage && isLogoOf(title, p.title, p.pageimage))
    // What follows the name only counts who asked.
    logoPages.set(`${language}:${title}`, page?.thumbnail?.source.split('?')[0] ?? null)
  }
}

/** A game's logo from its page on one of those Wikipedias. `ahead`: games that come next. */
async function fromLogoPage(
  language: Language,
  title: string,
  ahead: string[],
): Promise<Found | null> {
  const isKnown = (t: string) => logoPages.has(`${language}:${t}`)
  if (!isKnown(title)) {
    const others = ahead.filter((t) => t !== title && !isKnown(t))
    await readLogoPages(language, [title, ...new Set(others)].slice(0, MOST_GAMES))
  }
  const url = logoPages.get(`${language}:${title}`)
  const logo = url ? await firstPicture([url]) : null
  return logo && isClear(logo.body) ? logo : null
}

const searched = z.object({
  query: z
    .object({
      pages: z.record(
        z.string(),
        z.object({
          title: z.string(),
          pageimage: z.string().optional(),
          images: z.array(z.object({ title: z.string() })).optional(),
        }),
      ),
    })
    .optional(),
})

/** Whether a file is named after this very game and is its logo. A page has those of others too. */
export function isNamedLogoOf(title: string, file: string): boolean {
  const name = file.replace(/\.(svg|png)$/i, '').replace(/_/g, ' ')
  if (name.length === file.length || !/\blogo\b|\bwordmark\b/i.test(name)) return false
  // `"Shadow of the Colossus (2018) Logo"`: which edition does not matter.
  return gameKey(name.replace(/\([^)]*\)|\blogo\b|\bwordmark\b/gi, ' ')) === gameKey(title)
}

/**
 * A game's logo from the French Wikipedia, which has one of most games, where the page is not
 * called what the console calls the game: `"inFAMOUS Second Son"` has no colon there.
 */
async function fromLogoSearch(title: string): Promise<Found | null> {
  const api = 'https://fr.wikipedia.org/w/api.php?action=query&format=json'
  const found = await answer(
    `${api}&generator=search&gsrlimit=5&prop=pageimages%7Cimages&piprop=name&pilicense=any&imlimit=500&gsrsearch=${encodeURIComponent(`${title} jeu vidéo`)}`,
  )
  const pages = Object.values((found ? searched.parse(found).query : null)?.pages ?? {})
  const name = pages
    .filter((page) => sameGame(page.title.replace(/ \([^)]*\)$/, ''), title))
    .flatMap(({ pageimage = '', images = [] }) => [
      pageimage,
      // With the word for a file in front, in French.
      ...images.map((image) => image.title.replace(/^[^:]+:/, '')),
    ])
    .find((file) => isNamedLogoOf(title, file))
  if (!name) return null
  const about = await answer(
    `${api}&prop=imageinfo&iiprop=url&iiurlwidth=500&titles=${encodeURIComponent(`File:${name}`)}`,
  )
  const [file] = Object.values(about === null ? {} : commonsFile.parse(about).query.pages)
  const picture = file?.imageinfo?.[0]
  const url = (picture?.thumburl ?? picture?.url)?.split('?')[0]
  const logo = url ? await firstPicture([url]) : null
  return logo && isClear(logo.body) ? logo : null
}

/** Where a scan of the printed box is, for the newer systems that libretro has little of. */
function boxScanUrl(id: string, title: string): string | undefined {
  boxScans ??= readBoxScans()
  return boxScans.get(id)?.get(gameKey(title))
}

/** Whether the game was sold in a box for this system, as far as the list goes. */
export const hasBoxScan = (id: SystemId, title: string) => boxScanUrl(id, title) !== undefined

/**
 * Set apart by name, so that a scan never takes the file of the cover it replaces, and the
 * shelf knows that the console's strip is printed on it.
 */
const boxScanName = (name: string) => `${name}--box`

const LIBRETRO = 'https://raw.githubusercontent.com/libretro-thumbnails/'

/** Whether a scan of the printed box could take the place of this saved cover. */
function isOutdated(name: string, file: string | null): boolean {
  if (file?.startsWith(`${FOLDER}/${boxScanName(name)}.`)) return false
  const [id = '', ...title] = name.split('-')
  // The name of the artwork is the title's key, which compares like the title itself.
  return boxScanUrl(id, title.join(' ')) !== undefined
}

type Kind = 'Named_Boxarts' | 'Named_Logos'

/** Written by `scripts/archive-names.mjs`: titles, by how the names of their files end. */
const archiveSchema = z.partialRecord(
  z.enum(SYSTEM_IDS),
  z.object({
    boxes: z.record(z.string(), z.string()),
    logos: z.record(z.string(), z.string()),
  }),
)
let archive: z.infer<typeof archiveSchema> | undefined
const archiveNames = new Map<string, Map<string, string>>()

/** What libretro calls its files that are not simply named after the title and a region. */
function namesIn(id: SystemId, kind: Kind): Map<string, string> {
  const list = `${id}/${kind}`
  let names = archiveNames.get(list)
  if (!names) {
    // Read when first needed, and of one system only: it is long.
    archive ??= archiveSchema.parse(JSON.parse(archiveIndex))
    const endings = archive[id]?.[kind === 'Named_Logos' ? 'logos' : 'boxes'] ?? {}
    names = new Map(
      Object.entries(endings).flatMap(([ending, titles]) =>
        titles.split('|').map((t): [string, string] => [gameKey(t), t + ending]),
      ),
    )
    archiveNames.set(list, names)
  }
  return names
}

/** A picture from libretro's archive: scans of boxes, or games' names on a clear background. */
async function fromLibretro(id: SystemId, title: string, kind: Kind): Promise<Found | null> {
  const folder = system(id).libretro
  if (!folder) return null
  const odd = namesIn(id, kind)
  // Where not a single logo has a name of its own there are none, as for the PS4.
  if (kind === 'Named_Logos' && odd.size === 0) return null
  const base = `${LIBRETRO}${folder.replace(/ /g, '_')}/master/${kind}`
  const known = odd.get(gameKey(title))
  const names = known ? [known] : REGIONS.map((region) => archiveTitle(title) + region)
  for (const file of names) {
    const url = `${base}/${encodeURIComponent(file)}.png`
    const body = await download(url)
    if (!body) continue
    if (isDrawable(body)) return { url, body }
    // The same picture under another name is a link: a file with only that name in it.
    const name = body.length < 300 ? new TextDecoder().decode(body).trim() : ''
    if (!/^[^/\n]+\.png$/.test(name)) continue
    const found = await firstPicture([`${base}/${encodeURIComponent(name)}`])
    if (found) return found
  }
  return null
}

const steamSearch = z.object({ items: z.array(z.object({ id: z.number(), name: z.string() })) })
const steamApps = new Map<string, number | null>()

/** Steam's number for a game, asked once; `null` when it is not sold there. */
export async function steamApp(title: string): Promise<number | null> {
  const known = steamApps.get(title)
  if (known !== undefined) return known
  const found = await answer(
    `https://store.steampowered.com/api/storesearch/?l=english&cc=US&term=${encodeURIComponent(title)}`,
  )
  const items = found === null ? [] : steamSearch.parse(found).items
  const app = items.find((i) => sameGame(i.name, title))?.id ?? null
  steamApps.set(title, app)
  return app
}

/** Needs no key, but only knows games that are on Steam too. */
async function fromSteam(
  title: string,
  picture: 'library_hero.jpg' | 'library_600x900_2x.jpg' | 'logo.png',
): Promise<Found | null> {
  const app = await steamApp(title)
  if (app === null) return null
  return firstPicture([`https://cdn.cloudflare.steamstatic.com/steam/apps/${app}/${picture}`])
}

const tumbler = z.object({ links: z.array(z.unknown()).nullish() })
const product = z.object({
  id: z.string().nullish(),
  name: z.string(),
  playable_platform: z.array(z.string()).nullish(),
  images: z.array(z.object({ type: z.number(), url: z.string() })).nullish(),
})
type Picture = { type: number; url: string }
const storeGames = new Map<string, z.infer<typeof product>[]>()

/** Kinds of picture in the PlayStation Store: the square cover, and wide art 1920 or 1280 across. */
const SQUARE = [10]
const WIDE = [12, 13]

/** `"ELDEN RING PS4 & PS5"` → `"ELDEN RING"`. */
function playStationTitle(name: string): string {
  return name
    .replace(/[™®]/g, '')
    .replace(
      /[\s:(–-]+(?:for\s+)?PS[45](?:\s*(?:&|and|\/)\s*PS[45])?(?:\s+(?:version|edition))?\s*\)?\s*$/i,
      '',
    )
}

/** What the PlayStation Store sells of a game, asked once: this console's edition first. */
async function playStationGames(id: SystemId, title: string) {
  const key = `${id}:${title}`
  const known = storeGames.get(key)
  if (known) return known
  // It finds nothing at all for a title with an apostrophe, `&` or `:` in it.
  const words = title
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}-]+/gu, ' ')
    .trim()
  const found = await answer(
    `https://store.playstation.com/store/api/chihiro/00_09_000/tumbler/GB/en/999/${encodeURIComponent(words)}?suggested_size=10`,
  )
  const links = found === null ? [] : (tumbler.parse(found).links ?? [])
  const same = links.flatMap((link) => {
    const entry = product.safeParse(link)
    return entry.success && sameGame(playStationTitle(entry.data.name), title) ? [entry.data] : []
  })
  // The store names its consoles the way the shelf does: `PS5`, `PS4™`.
  const { short } = system(id)
  const games = preferring(same, (entry) =>
    (entry.playable_platform ?? []).some((console) => console.startsWith(short)),
  )
  storeGames.set(key, games)
  return games
}

async function playStationArt(id: SystemId, title: string): Promise<Picture[]> {
  return (await playStationGames(id, title)).flatMap((game) => game.images ?? [])
}

const VULCAN = 'https://vulcan.dl.playstation.net/'
const IMAGES = 'https://image.api.playstation.com/'

/** A smaller copy of a PlayStation Store picture: the originals are a megabyte and more. */
function resized(url: string, width: number): string {
  const small = url.startsWith(VULCAN) ? `${IMAGES}vulcan/${url.slice(VULCAN.length)}` : url
  return small.startsWith(IMAGES) ? `${small.split('?')[0]}?w=${width}` : url
}

function playStationPicture(art: Picture[], kinds: number[]): Picture | undefined {
  return kinds.flatMap((kind) => art.find((p) => p.type === kind) ?? [])[0]
}

async function fromPlayStation(
  id: SystemId,
  title: string,
  kinds: number[],
  width: number,
): Promise<Found | null> {
  const picture = playStationPicture(await playStationArt(id, title), kinds)
  return picture ? firstPicture(new Set([resized(picture.url, width), picture.url])) : null
}

/** What a product page calls its wide picture, and the game's name on a clear background. */
type Role = 'GAMEHUB_COVER_ART' | 'LOGO'
const productArt = new Map<string, Partial<Record<Role, string>>>()

/** The pictures on a game's own page, asked once: the search has no wide ones of newer games. */
async function productPictures(id: SystemId, title: string) {
  const key = `${id}:${title}`
  const known = productArt.get(key)
  if (known) return known
  const games = await ask(['playstation', () => playStationGames(id, title)])
  if (!games) throw new Error('The search that leads to the page gave no answer.')
  const entry = games.find((game) => game.id)?.id
  const page =
    entry &&
    (await pageText(`https://store.playstation.com/en-gb/product/${encodeURIComponent(entry)}`))
  const art: Partial<Record<Role, string>> = {}
  for (const role of ['GAMEHUB_COVER_ART', 'LOGO'] as const) {
    // The page is a megabyte of HTML around the data: the first one is this game's.
    const [, url] =
      new RegExp(`"role":"${role}"[^{}]*?"url":"(https://[^"\\\\]+)"`).exec(page || '') ?? []
    if (url) art[role] = url
  }
  productArt.set(key, art)
  return art
}

async function fromProduct(
  id: SystemId,
  title: string,
  role: Role,
  width: number,
): Promise<Found | null> {
  const url = (await productPictures(id, title))[role]
  return url ? firstPicture([resized(url, width)]) : null
}

const eshop = z.object({ response: z.object({ docs: z.array(z.unknown()) }) })
const eshopGame = z.object({
  title: z.string(),
  publisher: z.string().nullish(),
  excerpt: z.string().nullish(),
  system_names_txt: z.array(z.string()).nullish(),
  image_url: z.string().nullish(),
  image_url_sq_s: z.string().nullish(),
  image_url_h16x9_s: z.string().nullish(),
  image_url_h2x1_s: z.string().nullish(),
})
type EshopGame = z.infer<typeof eshopGame>
const eshopGames = new Map<string, EshopGame[]>()

/** `"Mario Kart 8 Deluxe – Nintendo Switch 2 Edition"` is the same game. */
const NINTENDO_EDITION = /\s*[–—-]\s*Nintendo Switch(?: 2)? Edition$/i

/** What Nintendo's site has of a game, asked once: this system's edition first. */
export async function nintendoGames(id: SystemId, title: string): Promise<EshopGame[]> {
  const key = `${id}:${title}`
  const known = eshopGames.get(key)
  if (known) return known
  const found = await answer(
    `https://searching.nintendo-europe.com/en/select?q=${encodeURIComponent(title)}&fq=type%3AGAME&rows=8&wt=json`,
  )
  const docs = found === null ? [] : eshop.parse(found).response.docs
  const same = docs.flatMap((doc) => {
    const game = eshopGame.safeParse(doc)
    return game.success && sameGame(game.data.title.replace(NINTENDO_EDITION, ''), title)
      ? [game.data]
      : []
  })
  const { name } = system(id)
  const games = preferring(same, (game) => (game.system_names_txt ?? []).includes(name))
  eshopGames.set(key, games)
  return games
}

const withScheme = (url: string) => (url.startsWith('//') ? `https:${url}` : url)

async function nintendoCover(id: SystemId, title: string): Promise<string | null> {
  const games = await nintendoGames(id, title)
  const url = games.map((game) => game.image_url || game.image_url_sq_s).find(Boolean)
  return url ? withScheme(url) : null
}

/** Nintendo's wide pictures of a game, in the one larger size its site makes of them. */
async function nintendoWide(id: SystemId, title: string): Promise<string[]> {
  const games = await nintendoGames(id, title)
  return games.flatMap((game) => {
    const wide = [game.image_url_h16x9_s, game.image_url_h2x1_s].flatMap((url) => url || [])
    // At this size a PNG is several megabytes.
    return preferring(wide, (url) => /\.jpe?g$/i.test(url)).map((url) =>
      withScheme(url).replace(/500w(?=\.\w+$)/, '1600w'),
    )
  })
}

/**
 * Who to ask for a cover, in order: box scans, Steam, then the console maker's own shop.
 * Steam is not asked about the older systems: what it sells under the name of one of
 * their games is often a remake.
 */
const boxPages = z.object({
  query: z
    .object({
      pages: z.record(
        z.string(),
        z.object({
          title: z.string(),
          pageimage: z.string().optional(),
          thumbnail: z
            .object({ source: z.string(), width: z.number(), height: z.number() })
            .optional(),
          pageprops: z.object({ 'wikibase-shortdesc': z.string().optional() }).optional(),
        }),
      ),
    })
    .optional(),
})

/** The box at the top of the game's page on Wikipedia. It is small, but it is the right one. */
async function fromBoxPage(title: string): Promise<Found | null> {
  const found = await answer(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages%7Cpageprops&ppprop=wikibase-shortdesc&piprop=name%7Cthumbnail&pithumbsize=600&pilicense=any&titles=${joined(pageNames(title, '(video game)'))}`,
  )
  const pages = Object.values((found ? boxPages.parse(found).query?.pages : null) ?? {})
  const box = pages.find(
    ({ title: page, pageimage: file = '', thumbnail: picture, pageprops }) =>
      picture &&
      isGamePage(page, pageprops?.['wikibase-shortdesc'], title) &&
      // Some pages have the logo there, or a drawing for the page of a series.
      /\.(jpe?g|png|webp)$/i.test(file) &&
      !/logo|icon|wordmark/i.test(file) &&
      picture.width / picture.height > 0.5 &&
      picture.width / picture.height < 1.5,
  )
  return box?.thumbnail ? firstPicture([box.thumbnail.source.split('?')[0] ?? '']) : null
}

function coverLooks(id: SystemId, title: string): Look<Found>[] {
  const { libretro, store } = system(id)
  const box = boxScanUrl(id, title)
  const looks: Look<Found>[] = []
  if (box) looks.push(['scan', () => firstPicture([box])])
  if (libretro) looks.push(['scan', () => fromLibretro(id, title, 'Named_Boxarts')])
  if (!libretro || store === 'playstation') {
    looks.push(['steam', () => fromSteam(title, 'library_600x900_2x.jpg')])
  }
  if (store === 'playstation') {
    looks.push(['playstation', () => fromPlayStation(id, title, SQUARE, 600)])
  }
  if (store === 'nintendo') {
    looks.push([
      'nintendo',
      async () => {
        const url = await nintendoCover(id, title)
        return url ? firstPicture([url]) : null
      },
    ])
  }
  looks.push(['wikipedia', () => fromBoxPage(title)])
  return looks
}

/** Who to ask for a wide picture: the console maker's own comes first, as it fills the screen. */
function wideLooks(id: SystemId, title: string): Look<Found>[] {
  const { store } = system(id)
  const looks: Look<Found>[] = [['steam', () => fromSteam(title, 'library_hero.jpg')]]
  if (store === 'playstation') {
    looks.unshift(['product', () => fromProduct(id, title, 'GAMEHUB_COVER_ART', 1920)])
    looks.push(['playstation', () => fromPlayStation(id, title, WIDE, 1280)])
  }
  if (store === 'nintendo') {
    looks.unshift([
      'nintendo',
      async () => {
        const wide = await firstPicture(await nintendoWide(id, title))
        return wide && { ...wide, titled: true }
      },
    ])
  }
  return looks
}

function logoLooks(id: SystemId, title: string, ahead: string[]): Look<Found>[] {
  const looks: Look<Found>[] = [['steam', () => fromSteam(title, 'logo.png')]]
  if (system(id).store === 'playstation') {
    looks.unshift(['product', () => fromProduct(id, title, 'LOGO', 720)])
  }
  if (system(id).libretro) {
    looks.unshift(['scan', () => fromLibretro(id, title, 'Named_Logos')])
  }
  looks.push(['logos', () => fromLogoPage('fr', title, ahead)])
  looks.push(['logos', () => fromLogoPage('de', title, ahead)])
  // Last, as they take several questions a game.
  looks.push(['commons', () => fromCommons(title)])
  looks.push(['logos', () => fromLogoSearch(title)])
  return looks
}

/** The index, without the misses of an older list of sources: those are asked again. */
async function readIndex(): Promise<z.infer<typeof indexSchema>> {
  const index = await readCache(INDEX, indexSchema, {})
  if (index[MARK] === String(ART_SOURCES)) return index
  const found = Object.entries(index).filter(([, file]) => file !== null)
  return { ...Object.fromEntries(found), [MARK]: String(ART_SOURCES) }
}

async function keep(name: string, body: Uint8Array): Promise<string> {
  const type = imageType(body)
  if (!type) throw new Error('This picture is not a JPEG or PNG.')
  if (!isDrawable(body)) throw new Error('This picture is too large for the console.')
  await fs.mkdir({ path: FOLDER })
  const path = `${FOLDER}/${name}.${type}`
  await fs.writeFile({ path, data: body })
  return path
}

/**
 * Looks for a cover for one game, once: a box scan, Steam's, or else the console
 * maker's shop. Resolves the saved picture, or `null` when there is none. A miss is
 * remembered only when every source answered. Rejects when none can be reached, so
 * it is tried again another time.
 *
 * A saved cover that `savedOutdated` lists is asked for once more, as a box scan only.
 * It stays the answer until the scan is saved.
 */
export const fetchScan = createServerFn({ method: 'POST' })
  .validator(query)
  .handler(async ({ data }): Promise<string | null> => {
    startLookUp()
    const { system: id, title } = data
    const name = artName(id, title)
    const known = (await readIndex())[name]
    if (known !== undefined && !isOutdated(name, known)) return known
    // A cover that could be better is still better than none.
    if (known && !(await mayGoOnline())) return known
    await mustBeOnline()
    const box = boxScanUrl(id, title)
    const looks: Look<Found>[] =
      known && box ? [['scan', () => firstPicture([box])]] : await allowed(coverLooks(id, title))
    const { found, unanswered } = await firstOf(looks)
    if (!found && known) return known
    if (!found && unanswered > 0 && isAnyResting()) throw new Busy(title)
    if (!found && unanswered === looks.length) throw offline()
    const scanned =
      found?.url === box || (MARKED.has(id) && found?.url.startsWith(LIBRETRO) === true)
    const saved = found ? await keep(scanned ? boxScanName(name) : name, found.body) : null
    if (saved || unanswered === 0) {
      await inTurn(async () => writeJson(INDEX, { ...(await readIndex()), [name]: saved }))
    }
    // Last, so the index never names a file that is gone.
    if (known && known !== saved) await fs.remove({ path: known }).catch(() => {})
    return saved
  })

/** Every cover looked for so far, by artwork name; `null` when there is none. Asks no network. */
export async function savedCovers(): Promise<Record<string, string | null>> {
  const { [MARK]: _, ...found } = await readIndex()
  return found
}

/** The names of saved covers that `fetchScan` can replace with a scan of the printed box. */
export async function savedOutdated(): Promise<string[]> {
  const found = Object.entries(await savedCovers())
  return found.flatMap(([name, file]) => (isOutdated(name, file) ? [name] : []))
}

const matches = z.object({ data: z.array(z.object({ id: z.number(), name: z.string() })) })

/**
 * Asks SteamGridDB about one game. `undefined` when it does not know the game; with
 * `alike`, the one with the most similar name will do.
 */
async function steamGridDb(key: string, title: string, alike = false) {
  const ask = async (path: string): Promise<unknown> => {
    const res = await request(`https://www.steamgriddb.com/api/v2${path}`, {
      Authorization: `Bearer ${key}`,
    })
    if (res.status === 401) throw new Error('SteamGridDB did not accept your key.')
    if (res.status !== 200) throw new Error(`SteamGridDB answered ${res.status}.`)
    return JSON.parse(new TextDecoder().decode(res.body))
  }
  const list = matches.parse(await ask(`/search/autocomplete/${encodeURIComponent(title)}`)).data
  const game = list.find((g) => sameGame(g.name, title)) ?? (alike ? list[0] : undefined)
  return game && { id: game.id, ask }
}

const pictures = z.object({ data: z.array(z.object({ url: z.string() })) })
const STATIC = 'types=static&mimes=image/png,image/jpeg'

/**
 * Looks for the wide picture behind one game, and for its logo. A miss is remembered
 * when every source answered, until there is a key to ask SteamGridDB with. Resolves
 * what the shelf should go by for now. Rejects when no source can be reached.
 */
export const fetchHero = createServerFn({ method: 'POST' })
  .validator(
    query.extend({
      key: z.string().max(100),
      /** Games that will be asked about next. */
      ahead: z.array(z.string().max(300)).max(50).optional(),
    }),
  )
  .handler(async ({ data }): Promise<Heroes[string] & { later?: boolean }> => {
    startLookUp()
    const { title, key } = data
    const name = artName(data.system, title)
    const known = (await savedHeroes())[name]
    if (known && isSettled(known, key)) return known
    await mustBeOnline()

    let refused = false
    const quiet = (e: unknown) => {
      console.warn('covers: nothing from SteamGridDB', e)
      refused = true
      return null
    }
    // `null` when SteamGridDB was not asked, or gave no proper answer.
    const grid = key ? await steamGridDb(key, title).then((game) => ({ game }), quiet) : null
    const fromGrid = async (path: (id: number) => string) => {
      const game = grid?.game
      if (!game) return null
      const body = await game
        .ask(path(game.id))
        .then((list) => {
          const [first] = pictures.parse(list).data
          return first ? download(first.url) : null
        })
        .catch(quiet)
      return body && isDrawable(body) ? body : null
    }
    const search = async (kind: string, path: (id: number) => string, all: Look<Found>[]) => {
      const looks = await allowed(all)
      const body = await fromGrid(path)
      const { found, unanswered } = body
        ? { found: { url: '', body } as Found, unanswered: 0 }
        : await firstOf(looks)
      const file = found ? await keep(`${name}-${kind}${found.ink ? INK : ''}`, found.body) : null
      return { file, titled: found?.titled, unanswered, of: looks.length }
    }

    // What is there already is kept: only what is missing is looked for.
    let { file, logo, titled } = known ?? { file: null, logo: null, titled: undefined }
    const searched: Awaited<ReturnType<typeof search>>[] = []
    if (!file) {
      // The largest size takes long to read on the console, and is dimmed anyway.
      const path = (id: number) => `/heroes/game/${id}?dimensions=1920x620,1600x650&${STATIC}`
      const part = await search('hero', path, wideLooks(data.system, title))
      searched.push(part)
      file = part.file
      titled = part.file ? part.titled === true : undefined
    }
    if (!logo) {
      const path = (id: number) => `/logos/game/${id}?types=static&mimes=image/png`
      const part = await search('logo', path, logoLooks(data.system, title, data.ahead ?? []))
      searched.push(part)
      logo = part.file
    }

    const found = searched.some((s) => s.file)
    const sure = searched.every((s) => s.unanswered === 0)
    if (!found && !grid && searched.every((s) => s.unanswered === s.of)) throw offline()
    const hero = { file, logo, titled, keyed: key !== '', sources: ART_SOURCES }
    // Saved as from no list of sources when one of them was down, so it is asked again next time.
    if (found || sure) {
      // The same for SteamGridDB: a mistyped key is no answer.
      const saved = { ...hero, keyed: hero.keyed && !refused, sources: sure ? ART_SOURCES : 0 }
      await inTurn(async () => writeJson(HEROES, { ...(await savedHeroes()), [name]: saved }))
    }
    // Who said that it was too much may have it, a little later.
    if (!logo && !sure && isAnyResting()) return { ...hero, sources: 0, later: true }
    return hero
  })

/** Every wide picture looked for so far, by artwork name. Asks no network. */
export function savedHeroes(): Promise<Heroes> {
  return readCache(HEROES, heroesSchema, {})
}

const grids = z.object({
  data: z.array(z.object({ url: z.string(), thumb: z.string() })),
})
/**
 * Covers to choose from: box scans, Steam's, the console maker's shop, then
 * SteamGridDB when there is a key. Asks every source, also one that was down before.
 */
export const searchCovers = createServerFn({ method: 'POST' })
  .validator(query.extend({ key: z.string().max(100) }))
  .handler(async ({ data }): Promise<CoverChoice[]> => {
    await mustBeOnline()
    startLookUp()
    const { system: id, title } = data
    const choices: CoverChoice[] = []
    // Known to be there: the list is tied to one commit.
    const box = boxScanUrl(id, title)
    if (box) choices.push({ url: box, preview: box, source: 'Box scan' })
    const scan = await ask(['scan', () => fromLibretro(id, title, 'Named_Boxarts')], true)
    if (scan) choices.push({ url: scan.url, preview: scan.url, source: 'Box scan' })
    const steam = await ask(['steam', () => fromSteam(title, 'library_600x900_2x.jpg')], true)
    if (steam) choices.push({ url: steam.url, preview: steam.url, source: 'Steam' })
    const { store } = system(id)
    if (store === 'playstation' && (await mayAskSony())) {
      const art = await ask(['playstation', () => playStationArt(id, title)], true)
      const cover = playStationPicture(art ?? [], SQUARE)
      if (cover) {
        const [url, preview] = [resized(cover.url, 600), resized(cover.url, 300)]
        choices.push({ url, preview, source: 'PlayStation Store' })
      }
    }
    if (store === 'nintendo') {
      const url = await ask(['nintendo', () => nintendoCover(id, title)], true)
      if (url) choices.push({ url, preview: url, source: 'Nintendo' })
    }
    // Better these than an error, when the others took all the time there is.
    if (!data.key || Date.now() >= lookUpEnds) return choices

    try {
      const game = await steamGridDb(data.key, title, true)
      if (!game) return choices
      const path = `/grids/game/${game.id}?dimensions=600x900&${STATIC}`
      for (const g of grids.parse(await game.ask(path)).data.slice(0, 11)) {
        choices.push({ url: g.url, preview: g.thumb, source: 'SteamGridDB' })
      }
    } catch (e) {
      // A mistyped key takes nothing away from what the others have.
      if (choices.length === 0) throw e
      console.warn('covers: nothing from SteamGridDB', e)
    }
    return choices
  })

/** Saves a chosen cover, so it is there without a network. */
export const saveCover = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string().regex(/^[\p{L}\p{M}\p{N}_:. -]+$/u), url: z.url() }))
  .handler(async ({ data }): Promise<string> => {
    await mustBeOnline()
    startLookUp()
    const body = await download(data.url)
    if (!body) throw new Error('The picture could not be downloaded.')
    // A new name each time: the shelf remembers pictures by name.
    let hash = 5381
    for (const c of data.url) hash = ((hash * 33) ^ (c.codePointAt(0) ?? 0)) >>> 0
    return keep(`own-${data.id.replace(/[^\w-]+/g, '-')}-${hash.toString(36)}`, body)
  })
