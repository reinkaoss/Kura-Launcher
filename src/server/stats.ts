import { system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { systemOf } from '../lib/games'
import { openSqlite, type SqlValue } from '../lib/sqlite'
import { type AllStats, allStatsSchema, type Stats, type Trophies } from '../lib/stats'
import { countTrophies, readTrophies, trophySet } from '../lib/trophies'
import { readCache, writeJson } from './files'
import { http } from './gate'

/**
 * The console counts play time and trophies in files an app may not look at.
 * websrv (ps5-payload-dev) serves any file on this address, and is only ever
 * asked to read.
 */
const WEBSRV = 'http://127.0.0.1:8080/fs'
/** Everything asked for is on the console itself, so an answer comes at once or not at all. */
const TIMEOUT_MS = 1500

/** The database behind the console's own home screen, with one table for each person. */
const DATABASE = { folder: '/system_data/priv/mms', name: 'app.db', timeoutMs: 3000 }
/** It is a few megabytes. One much larger would hold up everything else. */
const MOST_BYTES = 32 << 20
const TABLE = /^tbl_iconinfo_(\d{10})$/
/** Nobody has played one game for thirty years. */
const MOST_SECONDS = 1e9
/** Before this the console only has dates that stand for "never". */
const FIRST_DATE = Date.UTC(2000, 0)

const FILE = 'data://stats.json'
const savedSchema = z.object({
  /** Whose figures these are, by the console's own number. */
  user: z.number().optional(),
  /** The database the play times are from, as it was then. */
  database: z.object({ size: z.number(), mtime: z.number() }).optional(),
  games: allStatsSchema,
})
type Saved = z.infer<typeof savedSchema>

const userSchema = z.number().int().nullable()

const readSaved = () => readCache<Saved>(FILE, savedSchema, { games: {} })

/** What was saved, unless it is somebody else's. `null`: it is not known who is asking. */
const ownedBy = (saved: Saved, user: number | null): Saved =>
  user === null || saved.user === user ? saved : { games: {} }

async function save(next: Saved): Promise<void> {
  await writeJson(FILE, next).catch((e: unknown) => console.warn('stats: not saved', e))
}

/**
 * How many questions in a row may still fail. Each could take its full time while
 * everything else waits, so without an answer to the first one websrv is left alone
 * until the app is started again. Once it has answered, one failure may be down to
 * a file it cannot read, and only a second one in a row means that it is gone.
 */
let chances = 1

/** A file of the console's, or `null` when it cannot be had. */
async function read(path: string): Promise<Uint8Array | null> {
  if (chances === 0) return null
  try {
    const res = await http.request({ url: WEBSRV + path, timeoutMs: TIMEOUT_MS })
    chances = 2
    return res.status === 200 ? res.body : null
  } catch (e) {
    chances--
    console.warn(`stats: no answer about ${path}`, e)
    return null
  }
}

const folderSchema = z.array(z.object({ name: z.string(), mtime: z.number(), size: z.number() }))

/** What is in a folder; nothing when that cannot be told. */
async function list(path: string): Promise<z.infer<typeof folderSchema>> {
  const body = await read(`${path}/?fmt=json`)
  try {
    return body ? folderSchema.parse(JSON.parse(new TextDecoder().decode(body))) : []
  } catch (e) {
    console.warn(`stats: ${path} could not be listed`, e)
    return []
  }
}

/** `2026-12-26 18:40:00.123`, in UTC. */
function dateOf(value: SqlValue | undefined): number | undefined {
  if (typeof value !== 'string') return undefined
  const ms = Date.parse(`${value.slice(0, 19).replace(' ', 'T')}Z`)
  return ms >= FIRST_DATE ? ms : undefined
}

/**
 * Play times from the console's database: the table of this person, or with
 * `null` of whoever played last. `null` when there is no such table.
 */
function readPlayed(
  file: Uint8Array,
  user: number | null,
): { user: number; games: AllStats } | null {
  const db = openSqlite(file)
  const people = db.tables.flatMap(({ name, columns }) => {
    const id = Number(TABLE.exec(name)?.[1] ?? Number.NaN)
    if (Number.isNaN(id) || (user !== null && id !== user)) return []
    const dates = ['lastPlayedDateOnConsole', 'lastPlayedDate'].filter((c) => columns.includes(c))
    // This one is also set for a title that was never played, so only for want of better.
    if (!dates.length) dates.push('lastAccessTime')
    const games: AllStats = {}
    let latest = 0
    for (const row of db.rows(name, ['titleId', 'playedTimeOnConsole', ...dates])) {
      const { titleId, playedTimeOnConsole: seconds } = row
      if (typeof titleId !== 'string') continue
      const stats: Stats = {}
      if (typeof seconds === 'number' && seconds > 0 && seconds < MOST_SECONDS) {
        stats.playSeconds = seconds
      }
      const last = dates.map((c) => dateOf(row[c])).find((ms) => ms !== undefined)
      if (last !== undefined) stats.lastPlayed = last
      if (Object.keys(stats).length) games[titleId] = stats
      latest = Math.max(latest, last ?? 0)
    }
    return [{ user: id, games, latest }]
  })
  const [first] = people.sort((a, b) => b.latest - a.latest)
  return first ? { user: first.user, games: first.games } : null
}

/** What was known last time, by title ID. */
export const readStats = createServerFn({ method: 'GET' }).handler(
  async (): Promise<AllStats> => (await readSaved()).games,
)

/**
 * Reads the play times of the whole library and resolves everything known
 * afterwards, by title ID. Meant to run once a session. When the console does
 * not answer that is what was known before, unless it was somebody else's.
 */
export const fetchPlayed = createServerFn({ method: 'POST' })
  .validator(z.object({ user: userSchema }))
  .handler(async ({ data }): Promise<AllStats> => {
    const user = data.user === null ? null : data.user >>> 0
    const saved = ownedBy(await readSaved(), user)
    // On a desktop this address belongs to something else.
    if ((await system.info()).platform !== 'ps5') return saved.games
    const { folder, name, timeoutMs } = DATABASE
    const file = (await list(folder)).find((f) => f.name === name)
    if (!file || file.size > MOST_BYTES) return saved.games
    // From before the download: if the console writes to it meanwhile, it is read again next time.
    const database = { size: file.size, mtime: file.mtime }
    const { size, mtime } = saved.database ?? {}
    if (size === database.size && mtime === database.mtime) return saved.games
    try {
      const res = await http.request({ url: `${WEBSRV}${folder}/${name}`, timeoutMs })
      const played = res.status === 200 ? readPlayed(res.body, user) : null
      if (!played) return saved.games
      const games = { ...played.games }
      for (const [id, { trophies }] of Object.entries(ownedBy(saved, played.user).games)) {
        if (trophies) games[id] = { ...games[id], trophies }
      }
      await save({ user: played.user, database, games })
      return games
    } catch (e) {
      console.warn('stats: the play times could not be read', e)
      return saved.games
    }
  })

/** The one person with a folder of their own; `null` when there are several, or none. */
async function onlyUser(): Promise<number | null> {
  const people = (await list('/user/home')).filter((f) => /^[\da-f]{8}$/i.test(f.name))
  const [only] = people
  return only && people.length === 1 ? Number.parseInt(only.name, 16) : null
}

/** Which set of trophies belongs to a game: the console's copy says so, or the game itself. */
async function setOf(titleId: string): Promise<string | null> {
  for (const folder of [`/system_data/priv/appmeta/${titleId}`, `/user/app/${titleId}/sce_sys`]) {
    const body = await read(`${folder}/trophy2/npbind.dat`)
    const set = body && trophySet(body)
    if (set) return set
  }
  return null
}

/**
 * Reads the trophies of one game. `null`: nothing is known about them. That is
 * always so for a PS4 game, whose trophies are in a file only the console can read.
 */
export const fetchTrophies = createServerFn({ method: 'POST' })
  .validator(z.object({ titleId: z.string().max(40), user: userSchema }))
  .handler(async ({ data: { titleId, user: asking } }): Promise<Trophies | null> => {
    const signedIn = asking === null ? null : asking >>> 0
    const saved = ownedBy(await readSaved(), signedIn)
    const known = saved.games[titleId]?.trophies ?? null
    // A title ID becomes part of a path, and only a real one passes this.
    if (systemOf(titleId, '') !== 'ps5') return known
    if ((await system.info()).platform !== 'ps5') return known
    const user = signedIn ?? saved.user ?? (await onlyUser())
    const set = user === null ? null : await setOf(titleId)
    if (user === null || !set) return known
    const folder = `/user/home/${user.toString(16).padStart(8, '0')}/trophy2/nobackup/data/${set}`
    const file = await read(`${folder}/TRPTITLE.DAT`)
    const trophies = file && countTrophies(readTrophies(file) ?? [])
    if (!trophies) return known
    const stats = { ...saved.games[titleId], trophies }
    await save({ ...saved, user, games: { ...saved.games, [titleId]: stats } })
    return trophies
  })
