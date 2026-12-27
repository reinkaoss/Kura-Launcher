import { system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { type Installed, installedSchema, systemOf } from '../lib/games'
import { inTurn, readCache, writeJson } from './files'
import { fs, http } from './gate'
import { imageType, isDrawable } from './pictures'

/**
 * ShadowMountPlus 1.7 lists the console's games on this address. An app may not
 * read that list itself, and nothing here changes anything on the console.
 */
const SHADOWMOUNT = 'http://127.0.0.1:10101/api/v1'
const CACHE = 'data://installed.json'
const ICONS = 'data://icons'

const reply = z.object({
  status: z.literal(0),
  games: z.array(
    z.object({
      title_id: z.string(),
      title_name: z.string().catch(''),
      platform: z.string().catch('unknown'),
      installed: z.boolean().catch(true),
      icon_url: z.string().nullish().catch(null),
    }),
  ),
})

/** The games the console listed last time. */
export async function savedInstalled(): Promise<Installed[]> {
  const games = await readCache(CACHE, z.array(installedSchema), [])
  // An address on the console, of an older version of this app: see `fetchIcon`.
  return games.map(({ icon, ...g }) => (icon?.startsWith('data://') ? { ...g, icon } : g))
}

/**
 * Asks the console for its games and saves the list; `null` when it does not answer.
 * It says "none" while it is still looking for them: then the list from last time stays.
 */
export const fetchInstalled = createServerFn({ method: 'POST' }).handler(
  async (): Promise<Installed[] | null> => {
    let games: Installed[]
    const before = await savedInstalled()
    try {
      const res = await http.request({
        url: `${SHADOWMOUNT}/games`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        timeoutMs: 4000,
      })
      const list = reply.parse(JSON.parse(new TextDecoder().decode(res.body)))
      const { titleId: own } = await system.info()
      games = list.games
        .filter((g) => g.installed && g.title_id !== own)
        .map((g) => ({
          titleId: g.title_id,
          name: g.title_name || g.title_id,
          system: systemOf(g.title_id, g.platform),
        }))
    } catch {
      return null
    }
    if (games.length === 0 && before.length > 0) return before
    // By what is on the disk: a game comes and goes with the drive that it is on.
    games = await Promise.all(
      games.map(async (g) => {
        const icon = iconOf(g.titleId)
        return (await isThere(icon)) ? { ...g, icon } : g
      }),
    )
    // A full disk must not hide the games: the list is right, only not kept.
    await writeJson(CACHE, games).catch((e) => console.warn('console: list not saved', e))
    return games
  },
)

const iconOf = (titleId: string) => `${ICONS}/${titleId}.png`

/** Not when it is empty, which a file is that was being written when the console went off. */
const isThere = (path: string) =>
  fs.stat({ path }).then(
    ({ size }) => size > 0,
    () => false,
  )

/** Longer than it ever takes: the answer comes from the same console. */
const ICON_MS = 2500
/** After this long no other icon is asked for, as nothing can be saved meanwhile. */
const ICONS_MS = 500

async function fetchIcon(titleId: string): Promise<string | null> {
  if (!/^[A-Z]{4}\d{5}$/.test(titleId)) return null
  const { status, body } = await http.request({
    url: `${SHADOWMOUNT}/games/icon?title_id=${titleId}`,
    timeoutMs: ICON_MS,
  })
  if (status !== 200 || imageType(body) !== 'png' || !isDrawable(body)) return null
  await fs.writeFile({ path: iconOf(titleId), data: body })
  return iconOf(titleId)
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
    await inTurn(async () => {
      const games = await savedInstalled()
      await writeJson(
        CACHE,
        games.map((g) => {
          const icon = got[g.titleId]
          return icon ? { ...g, icon } : g
        }),
      )
    })
    return got
  })
