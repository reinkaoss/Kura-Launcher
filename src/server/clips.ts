import { custom } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { isTile, system } from '../lib/systems'
import { query, startLookUp, steamApp } from './covers'
import { readCache, writeJson } from './files'
import { fs, http, microtrailer } from './gate'
import { MOVIE_MARKER, savedSettings } from './settings'

const root = 'data://clips'
const index = 'data://movies.json'
const max = 5 * 1024 * 1024
const schema = z.record(
  z.string(),
  z.object({ app: z.number().int().positive().nullable(), used: z.number() }),
)
type Index = z.infer<typeof schema>
const file = (app: number) => `${root}/${app}.mp4`
const token = z.string().regex(/^\d+-\d+$/)
const input = query.extend({ id: token })
const movies = z.object({
  success: z.literal(true),
  data: z.object({
    movies: z
      .array(
        z.object({
          id: z.number().int().positive(),
          hls_h264: z.string().nullish(),
        }),
      )
      .default([]),
  }),
})

/** Only the first trailer is tried. Do not persist a miss for a timeout or a busy server. */
async function sources(app: number) {
  const info = await http.request({
    url: `https://store.steampowered.com/api/appdetails?appids=${app}&filters=movies`,
    timeoutMs: 2000,
  })
  if (info.status !== 200) throw new Error('Steam unavailable')
  const [movie] = movies.parse(JSON.parse(new TextDecoder().decode(info.body))[app]).data.movies
  if (!movie) return []
  const urls = [`https://video.akamai.steamstatic.com/store_trailers/${movie.id}/microtrailer.mp4`]
  const hls = movie.hls_h264?.split('?')[0]
  if (hls) {
    const url = `${hls.slice(0, hls.lastIndexOf('/') + 1)}microtrailer.mp4`
    if (microtrailer.test(url)) urls.unshift(url)
  }
  return [...new Set(urls)]
}

// Release the server between the title match, metadata and each download.
// The UI can abandon a lookup without queuing more calls after selection changes.
let pending: { id: string; key: string; app: number; urls?: string[] } | undefined

async function download(url: string) {
  const res = await http.request({ url, headers: { Range: `bytes=0-${max}` }, timeoutMs: 3000 })
  if (res.status === 404 || res.status === 410) return null
  if (res.status !== 200 && res.status !== 206) throw new Error('Clip unavailable')
  if (
    res.body.length > max ||
    res.body.length < 12 ||
    new TextDecoder().decode(res.body.slice(4, 8)) !== 'ftyp'
  )
    return null
  return res.body
}

export async function storeClip(entries: Index, app: number, bytes: Uint8Array) {
  if (!(await fs.exists({ path: root }))) await fs.mkdir({ path: root })
  const seen = new Map<string, number>()
  for (const row of Object.values(entries))
    if (row.app) {
      const path = file(row.app)
      seen.set(path, Math.max(row.used, seen.get(path) ?? 0))
    }
  const existing = (await fs.clips()).filter((f) => !f.isDir && /^\d+\.mp4$/.test(f.name))
  const age = (name: string) => seen.get(`${root}/${name}`) ?? 0
  existing.sort((a, b) => age(a.name) - age(b.name))
  let total = existing.reduce((n, f) => n + f.size, bytes.length)
  for (const f of existing) {
    if (total <= 200 * 1024 * 1024) break
    await fs.remove({ path: `${root}/${f.name}` })
    total -= f.size
  }
  await fs.writeFile({ path: file(app), data: bytes })
}

export async function prepare({ id, system: platform, title }: z.infer<typeof input>) {
  const settings = await savedSettings()
  if (!settings.movingBackgrounds || settings.reducedMotion || isTile(platform)) return false
  const { libretro, store } = system(platform)
  if (libretro && store !== 'playstation') return false
  const entries = await readCache(index, schema, {})
  const key = JSON.stringify([platform, title])
  const known = entries[key]
  if (known?.app === null || (!known && !settings.onlineArt)) return false
  startLookUp()
  const step = pending?.id === id && pending.key === key ? pending : undefined
  const app = known?.app ?? step?.app ?? (await steamApp(title))
  const remember = async (found: number | null) => {
    entries[key] = { app: found, used: Date.now() }
    await writeJson(index, entries)
  }
  if (!app || !Number.isSafeInteger(app) || app < 1) {
    await remember(null)
    return false
  }
  const path = file(app)
  let bytes: Uint8Array
  if (await fs.exists({ path })) {
    const { size } = await fs.stat({ path })
    if (size > max || size < 12) {
      await fs.remove({ path })
      return false
    }
    bytes = await fs.readClip(path)
  } else {
    if (!settings.onlineArt) return false
    if (!step && !known) {
      pending = { id, key, app }
      return 'again' as const
    }
    if (!step?.urls) {
      const urls = await sources(app)
      if (!urls.length) {
        await remember(null)
        return false
      }
      pending = { id, key, app, urls }
      return 'again' as const
    }
    const url = step.urls.shift()
    if (!url) return false
    const found = await download(url)
    if (!found && step.urls.length) return 'again' as const
    if (!found) {
      await remember(null)
      return false
    }
    bytes = found
    await storeClip(entries, app, bytes)
  }
  pending = undefined
  await remember(app)
  await writeJson(MOVIE_MARKER, { id })
  return custom.video.feed({ id, bytes })
}

export const prepareClip = createServerFn({ method: 'POST' })
  .validator(input)
  .handler(({ data }) => prepare(data))
export const clearClipMarker = createServerFn({ method: 'POST' })
  .validator(token)
  .handler(async ({ data }) => {
    const marker = await readCache(MOVIE_MARKER, z.object({ id: token }), null)
    if (marker?.id === data) await fs.remove({ path: MOVIE_MARKER })
  })
