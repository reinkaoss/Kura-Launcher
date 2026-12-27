import { system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { type Installed, installedSchema, systemOf } from '../lib/games'
import { readCache, writeJson } from './files'
import { http } from './gate'

/**
 * ShadowMountPlus 1.7 lists the console's games on this address. An app may not
 * read that list itself, and nothing here changes anything on the console.
 */
const SHADOWMOUNT = 'http://127.0.0.1:10101/api/v1'
const CACHE = 'data://installed.json'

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
export const savedInstalled = () => readCache(CACHE, z.array(installedSchema), [])

/**
 * Asks the console for its games and saves the list; `null` when it does not answer.
 * It says "none" while it is still looking for them: then the list from last time stays.
 */
export const fetchInstalled = createServerFn({ method: 'POST' }).handler(
  async (): Promise<Installed[] | null> => {
    let games: Installed[]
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
          icon: `${SHADOWMOUNT}/games/icon?title_id=${encodeURIComponent(g.title_id)}`,
        }))
    } catch {
      return null
    }
    if (games.length === 0) {
      const before = await savedInstalled()
      if (before.length > 0) return before
    }
    // A full disk must not hide the games: the list is right, only not kept.
    await writeJson(CACHE, games).catch((e) => console.warn('console: list not saved', e))
    return games
  },
)
