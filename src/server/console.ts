import { http, system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { type Installed, installedSchema, systemOf } from '../lib/games'
import { readJson, writeJson } from './files'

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

export interface InstalledList {
  games: Installed[]
  /** `saved`: the list from last time, because the console did not answer. */
  from: 'console' | 'saved' | 'nowhere'
}

export const readInstalled = createServerFn({ method: 'GET' }).handler(
  async (): Promise<InstalledList> => {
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
      const games = list.games
        .filter((g) => g.installed && g.title_id !== own)
        .map((g) => ({
          titleId: g.title_id,
          name: g.title_name || g.title_id,
          system: systemOf(g.title_id, g.platform),
          icon: `${SHADOWMOUNT}/games/icon?title_id=${encodeURIComponent(g.title_id)}`,
        }))
      await writeJson(CACHE, games)
      return { games, from: 'console' }
    } catch {
      const games = await readJson(CACHE, z.array(installedSchema), [])
      return { games, from: games.length ? 'saved' : 'nowhere' }
    }
  },
)
