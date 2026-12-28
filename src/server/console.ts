import { system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { type Installed, installedSchema, systemOf } from '../lib/games'
import { inTurn, readCache, writeJson } from './files'
import { fs, http, ownAddress, safePath } from './gate'
import { imageType, isDrawable } from './pictures'

/**
 * Who lists the console's games: ShadowMountPlus 1.7 on every address of the console, and Kraken
 * Mount in the same words on 127.0.0.1, which answers there in the place of the other. Each
 * knows only its own games. An app may not read the console's list itself, and nothing here
 * changes anything on the console.
 */
export async function mounters(): Promise<string[]> {
  const own = await ownAddress()
  return [own, '127.0.0.1'].flatMap((ip) => (ip ? [`http://${ip}:10101/api/v1`] : []))
}

const CACHE = 'data://installed.json'
const ICONS = 'data://icons'
/** What the console's own home screen has behind each game, as large as the screen. */
export const SCENES = 'data://scenes'

/** It looks up each game before it answers at all, which takes long with many of them. */
const LIST_MS = 10_000

const reply = z.object({ status: z.literal(0), games: z.array(z.unknown()) })
const listed = z.object({
  title_id: z.string(),
  path: z
    .string()
    .transform((path) => path.replace(/\/+$/, ''))
    .refine(safePath)
    .optional()
    .catch(undefined),
  title_name: z.string().catch(''),
  /** What Kraken Mount calls that. */
  name: z.string().catch(''),
  platform: z.string().catch('unknown'),
  installed: z.boolean().catch(true),
})

/** The games in an answer. One that makes no sense does not hide the others. */
function gamesIn(body: Uint8Array) {
  const { games } = reply.parse(JSON.parse(new TextDecoder().decode(body)))
  const good = games.flatMap((g) => listed.safeParse(g).data ?? [])
  const odd = games.length - good.length
  if (odd) console.warn(`console: ${odd} of ${games.length} listed games could not be read`)
  if (odd && !good.length) throw new Error('none of the listed games could be read')
  return good
}

async function listOf(mounter: string) {
  const res = await http.request({
    url: `${mounter}/games`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    timeoutMs: LIST_MS,
  })
  if (res.status !== 200) throw new Error(`the list of games was answered with ${res.status}`)
  return gamesIn(res.body)
}

/** Whether nobody listens there, in the words of the console or of the desktop. */
const isRefused = (e: unknown) => /0x8041013d|refused/i.test(String(e))

/** Where each game is, as the console last said. The saved list lacks it when it could not be written. */
const places = new Map<string, string>()

/** Where the files of a game are, if the console ever said so. */
export const placeOf = async (titleId: string): Promise<string | undefined> =>
  places.get(titleId) ?? (await savedInstalled()).find((g) => g.titleId === titleId)?.path

/** The games the console listed last time. */
export async function savedInstalled(): Promise<Installed[]> {
  const games = await readCache(CACHE, z.array(installedSchema), [])
  // An address on the console, of an older version of this app: see `fetchIcon`.
  return games.map(({ icon, ...g }) => (icon?.startsWith('data://') ? { ...g, icon } : g))
}

/**
 * Asks the console for its games and saves the list; `null` when it does not answer.
 * It may say "none" while it is still looking for them, so that is not saved.
 */
export const fetchInstalled = createServerFn({ method: 'POST' }).handler(
  async (): Promise<Installed[] | null> => {
    const answers = await Promise.allSettled((await mounters()).map(listOf))
    const { titleId: own } = await system.info()
    const listed = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []))
    let games: Installed[] = listed
      .filter((g) => g.installed && g.title_id !== own)
      .map((g) => ({
        titleId: g.title_id,
        ...(g.path && { path: g.path }),
        name: g.title_name || g.name || g.title_id,
        system: systemOf(g.title_id, g.platform),
      }))
    const reasons = answers.flatMap((a) => (a.status === 'rejected' ? [a.reason] : []))
    // The one that is there but gave no list says more than the one that is not.
    const reason = reasons.find((e) => !isRefused(e)) ?? reasons[0]
    if (games.length === 0) {
      if (!reason) {
        console.warn('console: the list of games is empty')
        return games
      }
      console.warn('console: the installed games could not be read', reason)
      return null
    }
    if (reasons.some((e) => !isRefused(e))) {
      console.warn('console: only some of the installed games could be read', reason)
      for (const { titleId, name, system, path } of await savedInstalled())
        games.push({ titleId, name, system, ...(path && { path }) })
    }
    // Each once, by whoever named it first.
    const seen = new Map<string, Installed>()
    for (const game of games) {
      const first = seen.get(game.titleId)
      if (!first) seen.set(game.titleId, game)
      else if (!first.path && game.path) first.path = game.path
    }
    games = [...seen.values()]
    for (const { titleId, path } of games) if (path) places.set(titleId, path)
    console.info(`console: ${games.length} games are installed`)
    // By what is on the disk: a game comes and goes with the drive that it is on.
    games = await Promise.all(
      games.map(async (g) => {
        const [icon, scene] = [iconOf(g.titleId), sceneOf(g.titleId)]
        return {
          ...g,
          ...((await isThere(icon)) && { icon }),
          ...((await isThere(scene)) && { scene }),
        }
      }),
    )
    // A full disk must not hide the games: the list is right, only not kept.
    await writeJson(CACHE, games).catch((e) => console.warn('console: list not saved', e))
    return games
  },
)

const iconOf = (titleId: string) => `${ICONS}/${titleId}.png`
export const sceneOf = (titleId: string) => `${SCENES}/${titleId}.jpg`

/** Not when it is empty, which a file is that was being written when the console went off. */
const isThere = (path: string) =>
  fs.stat({ path }).then(
    ({ size }) => size > 0,
    () => false,
  )

/** Adds to the saved list what was found out about these games, so that the next start has it. */
export const remember = (found: Record<string, Partial<Installed>>): Promise<void> =>
  inTurn(async () => {
    const games = await savedInstalled()
    await writeJson(
      CACHE,
      games.map((g) => ({ ...g, ...found[g.titleId] })),
    )
  })

/** Longer than it ever takes: the answer comes from the same console. */
const ICON_MS = 2500
/** After this long no other icon is asked for, as nothing can be saved meanwhile. */
const ICONS_MS = 500

async function fetchIcon(titleId: string): Promise<string | null> {
  if (!/^[A-Z]{4}\d{5}$/.test(titleId)) return null
  let answered = false
  let failed: unknown
  for (const mounter of await mounters()) {
    const url = `${mounter}/games/icon?title_id=${titleId}`
    const answer = await http.request({ url, timeoutMs: ICON_MS }).catch((e: unknown) => {
      failed = e
    })
    if (!answer) continue
    answered = true
    const { status, body } = answer
    if (status !== 200 || imageType(body) !== 'png' || !isDrawable(body)) continue
    await fs.writeFile({ path: iconOf(titleId), data: body })
    return iconOf(titleId)
  }
  if (!answered) throw failed
  return null
}

/**
 * Gets the icons of installed games, which their tiles on the home screen have, and saves them.
 * Resolves the file of each that it got to, or `null` for one without an icon that can be shown.
 * Rejects when it did not get any.
 *
 * Shown by its address instead, one would be fetched by the engine, which waits 30 seconds
 * for each and does nothing else meanwhile: a few of them would hold up starting a game.
 */
export const fetchIcons = createServerFn({ method: 'POST' })
  .validator(z.object({ titleIds: z.array(z.string()) }))
  .handler(async ({ data: { titleIds } }): Promise<Record<string, string | null>> => {
    await fs.mkdir({ path: ICONS })
    const got: Record<string, string | null> = {}
    const end = Date.now() + ICONS_MS
    for (const id of titleIds) {
      try {
        got[id] = await fetchIcon(id)
      } catch (e) {
        if (Object.keys(got).length === 0) throw e
        break
      }
      if (Date.now() >= end) break
    }
    await remember(
      Object.fromEntries(
        Object.entries(got).flatMap(([id, icon]) => (icon ? [[id, { icon }]] : [])),
      ),
    )
    return got
  })
