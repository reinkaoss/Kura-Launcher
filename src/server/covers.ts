import { fs, http } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { ART_SOURCES, type Heroes, heroesSchema, isSettled } from '../lib/heroes'
import { SYSTEM_IDS, type SystemId, system } from '../lib/systems'
import { archiveTitle, artName, sameGame } from '../lib/titles'
import { readJson, writeJson } from './files'

const FOLDER = 'data://covers'
/** What was looked for: a file, or `null` when nobody has it. */
const INDEX = 'data://covers.json'
const indexSchema = z.record(z.string(), z.string().nullable())
/** Reserved entry of the index: the list of sources its misses were made with. */
const MARK = '#sources'
const HEROES = 'data://heroes.json'

const REGIONS = [' (USA)', ' (Europe)', ' (USA, Europe)', ' (World)', ' (Japan)', '']

const query = z.object({ system: z.enum(SYSTEM_IDS), title: z.string().min(1).max(120) })

export interface CoverChoice {
  url: string
  /** Smaller copy for the picker. */
  preview: string
  source: 'Box scan' | 'Steam' | 'PlayStation Store' | 'Nintendo' | 'SteamGridDB'
}

interface Found {
  url: string
  body: Uint8Array
}

/** Where pictures are asked for without a key. */
type Source = 'scan' | 'steam' | 'playstation' | 'nintendo'
type Look<T> = [Source, () => Promise<T | null>]

/**
 * Sources that could not be reached since the app started. Many consoles block
 * some of them, and each try costs a full timeout.
 */
const down = new Set<Source>()

/** Asks one source. One that cannot be reached is left alone for this session, unless `again`. */
async function ask<T>([source, look]: Look<T>, again = false): Promise<T | null> {
  if (down.has(source) && !again) return null
  try {
    const found = await look()
    down.delete(source)
    return found
  } catch (e) {
    console.warn(`covers: ${source} cannot be reached`, e)
    down.add(source)
    return null
  }
}

/** The first source that has it. When none has, `unanswered` counts those that could not say. */
async function firstOf<T>(looks: Look<T>[]) {
  for (const look of looks) {
    const found = await ask(look)
    if (found !== null) return { found, unanswered: 0 }
  }
  return { found: null, unanswered: looks.filter(([source]) => down.has(source)).length }
}

const offline = () => new Error('No source of artwork can be reached: offline, or blocked.')

/** Forgets which sources were down and what they said: a new session, for the tests. */
export function resetSources(): void {
  down.clear()
  steamApps.clear()
  storeArt.clear()
}

/** What a search answered; `null` when it has no such page. Throws when it gave no proper answer. */
async function answer(url: string): Promise<unknown> {
  const res = await http.request({ url, timeoutMs: 6000 })
  if (res.status === 404) return null
  if (res.status < 200 || res.status >= 300) throw new Error(`Answered ${res.status}: ${url}`)
  return JSON.parse(new TextDecoder().decode(res.body))
}

/** The entries for this console first. */
function preferring<T>(list: T[], here: (entry: T) => boolean): T[] {
  return [...list.filter(here), ...list.filter((entry) => !here(entry))]
}

/** `null` when there is no such file; throws when the network or the site is down. */
async function download(url: string, headers?: Record<string, string>) {
  const res = await http.request({ url, headers, timeoutMs: 6000 })
  // Busy or broken says nothing about the file.
  if (res.status === 429 || res.status >= 500) throw new Error(`Answered ${res.status}: ${url}`)
  return res.status >= 200 && res.status < 300 ? res.body : null
}

/** JPEG or PNG, the two formats the console can draw. */
export function imageType(b: Uint8Array): 'jpg' | 'png' | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  return null
}

function scanUrls(id: SystemId, title: string): string[] {
  const folder = system(id).libretro
  if (!folder) return []
  const base = `https://raw.githubusercontent.com/libretro-thumbnails/${folder.replace(/ /g, '_')}/master/Named_Boxarts`
  return REGIONS.map((r) => `${base}/${encodeURIComponent(archiveTitle(title) + r)}.png`)
}

async function firstScan(id: SystemId, title: string) {
  for (const url of scanUrls(id, title)) {
    const body = await download(url)
    if (body && imageType(body)) return { url, body }
  }
  return null
}

const steamSearch = z.object({ items: z.array(z.object({ id: z.number(), name: z.string() })) })
const steamApps = new Map<string, number | null>()

/** Steam's number for a game, asked once; `null` when it is not sold there. */
async function steamApp(title: string): Promise<number | null> {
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
  const url = `https://cdn.cloudflare.steamstatic.com/steam/apps/${app}/${picture}`
  const body = await download(url)
  return body && imageType(body) ? { url, body } : null
}

const tumbler = z.object({ links: z.array(z.unknown()).nullish() })
const product = z.object({
  name: z.string(),
  playable_platform: z.array(z.string()).nullish(),
  images: z.array(z.object({ type: z.number(), url: z.string() })).nullish(),
})
type Picture = { type: number; url: string }
const storeArt = new Map<string, Picture[]>()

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

/** The PlayStation Store's pictures of a game, asked once: this console's edition first. */
async function playStationArt(id: SystemId, title: string): Promise<Picture[]> {
  const key = `${id}:${title}`
  const known = storeArt.get(key)
  if (known) return known
  const found = await answer(
    `https://store.playstation.com/store/api/chihiro/00_09_000/tumbler/GB/en/999/${encodeURIComponent(title)}?suggested_size=10`,
  )
  const links = found === null ? [] : (tumbler.parse(found).links ?? [])
  const same = links.flatMap((link) => {
    const entry = product.safeParse(link)
    return entry.success && sameGame(playStationTitle(entry.data.name), title) ? [entry.data] : []
  })
  // The store names its consoles the way the shelf does: `PS5`, `PS4™`.
  const { short } = system(id)
  const art = preferring(same, (entry) =>
    (entry.playable_platform ?? []).some((console) => console.startsWith(short)),
  ).flatMap((entry) => entry.images ?? [])
  storeArt.set(key, art)
  return art
}

const VULCAN = 'https://vulcan.dl.playstation.net/'

/** A smaller JPEG of a PlayStation Store picture: the originals are PNGs of a megabyte and more. */
function resized(url: string, width: number): string {
  return url.startsWith(VULCAN)
    ? `https://image.api.playstation.com/vulcan/${url.slice(VULCAN.length)}?w=${width}`
    : url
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
  if (!picture) return null
  for (const url of new Set([resized(picture.url, width), picture.url])) {
    const body = await download(url)
    if (body && imageType(body)) return { url, body }
  }
  return null
}

const eshop = z.object({ response: z.object({ docs: z.array(z.unknown()) }) })
const eshopGame = z.object({
  title: z.string(),
  system_names_txt: z.array(z.string()).nullish(),
  image_url: z.string().nullish(),
  image_url_sq_s: z.string().nullish(),
})

/** `"Mario Kart 8 Deluxe – Nintendo Switch 2 Edition"` is the same game. */
const NINTENDO_EDITION = /\s*[–—-]\s*Nintendo Switch(?: 2)? Edition$/i

/** Where Nintendo keeps its picture of a game: this system's edition first. */
async function nintendoCover(id: SystemId, title: string): Promise<string | null> {
  const found = await answer(
    `https://searching.nintendo-europe.com/en/select?q=${encodeURIComponent(title)}&fq=type%3AGAME&rows=8&wt=json`,
  )
  if (found === null) return null
  const same = eshop.parse(found).response.docs.flatMap((doc) => {
    const game = eshopGame.safeParse(doc)
    return game.success && sameGame(game.data.title.replace(NINTENDO_EDITION, ''), title)
      ? [game.data]
      : []
  })
  const { name } = system(id)
  const url = preferring(same, (game) => (game.system_names_txt ?? []).includes(name))
    .map((game) => game.image_url || game.image_url_sq_s)
    .find(Boolean)
  if (!url) return null
  return url.startsWith('//') ? `https:${url}` : url
}

async function fromNintendo(id: SystemId, title: string): Promise<Found | null> {
  const url = await nintendoCover(id, title)
  const body = url ? await download(url) : null
  return url && body && imageType(body) ? { url, body } : null
}

/** Who to ask for a cover, in order: a box scan, Steam, then the console maker's own shop. */
function coverLooks(id: SystemId, title: string): Look<Found>[] {
  const { libretro, store } = system(id)
  const looks: Look<Found>[] = []
  if (libretro) looks.push(['scan', () => firstScan(id, title)])
  looks.push(['steam', () => fromSteam(title, 'library_600x900_2x.jpg')])
  if (store === 'playstation') {
    looks.push(['playstation', () => fromPlayStation(id, title, SQUARE, 600)])
  }
  if (store === 'nintendo') looks.push(['nintendo', () => fromNintendo(id, title)])
  return looks
}

/** The index, without the misses of an older list of sources: those are asked again. */
async function readIndex(): Promise<z.infer<typeof indexSchema>> {
  const index = await readJson(INDEX, indexSchema, {})
  if (index[MARK] === String(ART_SOURCES)) return index
  const found = Object.entries(index).filter(([, file]) => file !== null)
  return { ...Object.fromEntries(found), [MARK]: String(ART_SOURCES) }
}

async function keep(name: string, body: Uint8Array): Promise<string> {
  const type = imageType(body)
  if (!type) throw new Error('This picture is not a JPEG or PNG.')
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
 */
export const fetchScan = createServerFn({ method: 'POST' })
  .validator(query)
  .handler(async ({ data }): Promise<string | null> => {
    const name = artName(data.system, data.title)
    const known = (await readIndex())[name]
    if (known !== undefined) return known
    const looks = coverLooks(data.system, data.title)
    const { found, unanswered } = await firstOf(looks)
    if (!found && unanswered === looks.length) throw offline()
    const saved = found ? await keep(name, found.body) : null
    if (saved || unanswered === 0) await writeJson(INDEX, { ...(await readIndex()), [name]: saved })
    return saved
  })

/** Every cover looked for so far, by artwork name; `null` when there is none. */
export const readFound = createServerFn({ method: 'GET' }).handler(async () => {
  const { [MARK]: _, ...found } = await readIndex()
  return found
})

const matches = z.object({ data: z.array(z.object({ id: z.number() })) })

/** Asks SteamGridDB about one game. `undefined` when it does not know the game. */
async function steamGridDb(key: string, title: string) {
  const ask = async (path: string): Promise<unknown> => {
    const res = await http.request({
      url: `https://www.steamgriddb.com/api/v2${path}`,
      headers: { Authorization: `Bearer ${key}` },
      timeoutMs: 6000,
    })
    if (res.status === 401) throw new Error('SteamGridDB did not accept your key.')
    if (res.status !== 200) throw new Error(`SteamGridDB answered ${res.status}.`)
    return JSON.parse(new TextDecoder().decode(res.body))
  }
  const [game] = matches.parse(await ask(`/search/autocomplete/${encodeURIComponent(title)}`)).data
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
  .validator(query.extend({ key: z.string().max(100) }))
  .handler(async ({ data }): Promise<Heroes[string]> => {
    const { title, key } = data
    const name = artName(data.system, title)
    const known = (await readJson(HEROES, heroesSchema, {}))[name]
    if (known && isSettled(known, key)) return known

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
      return body && imageType(body) ? body : null
    }
    const search = async (kind: string, path: (id: number) => string, looks: Look<Found>[]) => {
      const body = await fromGrid(path)
      const { found, unanswered } = body ? { found: { body }, unanswered: 0 } : await firstOf(looks)
      const file = found ? await keep(`${name}-${kind}`, found.body) : null
      return { file, unanswered, of: looks.length }
    }

    // What is there already is kept: only what is missing is looked for.
    let { file, logo } = known ?? { file: null, logo: null }
    const searched: Awaited<ReturnType<typeof search>>[] = []
    if (!file) {
      const looks: Look<Found>[] = [['steam', () => fromSteam(title, 'library_hero.jpg')]]
      if (system(data.system).store === 'playstation') {
        looks.push(['playstation', () => fromPlayStation(data.system, title, WIDE, 1280)])
      }
      // The largest size takes long to read on the console, and is dimmed anyway.
      const path = (id: number) => `/heroes/game/${id}?dimensions=1920x620,1600x650&${STATIC}`
      const part = await search('hero', path, looks)
      searched.push(part)
      file = part.file
    }
    if (!logo) {
      const path = (id: number) => `/logos/game/${id}?types=static&mimes=image/png`
      const part = await search('logo', path, [['steam', () => fromSteam(title, 'logo.png')]])
      searched.push(part)
      logo = part.file
    }

    const found = searched.some((s) => s.file)
    const sure = searched.every((s) => s.unanswered === 0)
    if (!found && !grid && searched.every((s) => s.unanswered === s.of)) throw offline()
    const hero = { file, logo, keyed: key !== '', sources: ART_SOURCES }
    // Saved as from no list of sources when one of them was down, so it is asked again next time.
    if (found || sure) {
      const all = await readJson(HEROES, heroesSchema, {})
      // The same for SteamGridDB: a mistyped key is no answer.
      const saved = { ...hero, keyed: hero.keyed && !refused, sources: sure ? ART_SOURCES : 0 }
      await writeJson(HEROES, { ...all, [name]: saved })
    }
    return hero
  })

/** Every wide picture looked for so far, by artwork name. */
export const readHeroes = createServerFn({ method: 'GET' }).handler(() =>
  readJson(HEROES, heroesSchema, {}),
)

const grids = z.object({
  data: z.array(z.object({ url: z.string(), thumb: z.string() })),
})
/**
 * Covers to choose from: a box scan, Steam's, the console maker's shop, then
 * SteamGridDB when there is a key. Asks every source, also one that was down before.
 */
export const searchCovers = createServerFn({ method: 'POST' })
  .validator(query.extend({ key: z.string().max(100) }))
  .handler(async ({ data }): Promise<CoverChoice[]> => {
    const { system: id, title } = data
    const choices: CoverChoice[] = []
    const scan = await ask(['scan', () => firstScan(id, title)], true)
    if (scan) choices.push({ url: scan.url, preview: scan.url, source: 'Box scan' })
    const steam = await ask(['steam', () => fromSteam(title, 'library_600x900_2x.jpg')], true)
    if (steam) choices.push({ url: steam.url, preview: steam.url, source: 'Steam' })
    const { store } = system(id)
    if (store === 'playstation') {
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
    if (!data.key) return choices

    const game = await steamGridDb(data.key, title)
    if (!game) return choices
    const list = grids.parse(await game.ask(`/grids/game/${game.id}?dimensions=600x900&${STATIC}`))
    for (const g of list.data.slice(0, 11)) {
      choices.push({ url: g.url, preview: g.thumb, source: 'SteamGridDB' })
    }
    return choices
  })

/** Saves a chosen cover, so it is there without a network. */
export const saveCover = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.string().regex(/^[\w:. -]+$/u), url: z.url() }))
  .handler(async ({ data }): Promise<string> => {
    const body = await download(data.url)
    if (!body) throw new Error('The picture could not be downloaded.')
    // A new name each time: the shelf remembers pictures by name.
    let hash = 5381
    for (const c of data.url) hash = ((hash * 33) ^ (c.codePointAt(0) ?? 0)) >>> 0
    return keep(`own-${data.id.replace(/[^\w-]+/g, '-')}-${hash.toString(36)}`, body)
  })
