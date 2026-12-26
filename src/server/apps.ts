import { fs, http, system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { STOCK_APPS } from '../lib/apps'
import { imageType } from './covers'
import { readJson, writeJson } from './files'

/**
 * The console keeps the icons of its own apps where an app may not look, but
 * websrv (ps5-payload-dev) serves any file on this address, and nothing here
 * changes anything on the console. Without websrv the drawings in `src/apps` stay.
 */
const WEBSRV = 'http://127.0.0.1:8080'
/** The copy in use, then the one the firmware came with. */
const ROOTS = ['/mnt/rnps/apps', '/system_ex/rnps/apps']
const FOLDER = 'data://apps'
/** The icons read so far, by title ID. */
const INDEX = 'data://apps.json'
const indexSchema = z.record(z.string(), z.string())
export type AppIcons = z.infer<typeof indexSchema>

/** An icon is a few hundred kilobytes. */
const MOST_BYTES = 4 << 20

/** Width and height, when `b` is the start of a PNG. */
export function pngSize(b: Uint8Array): [number, number] | null {
  if (imageType(b) !== 'png' || b.length < 24) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return [view.getUint32(16), view.getUint32(20)]
}

/** Only what the shelf can certainly draw is kept: a saved icon is never asked about again. */
export function usableIcon(b: Uint8Array): boolean {
  const size = pngSize(b)
  return b.length <= MOST_BYTES && size !== null && size.every((n) => n >= 64 && n <= 2048)
}

/** A name that changes with the picture: the shelf remembers pictures by name. */
export function iconFile(id: string, b: Uint8Array): string {
  let hash = 5381
  for (const byte of b) hash = ((hash * 33) ^ byte) >>> 0
  return `${FOLDER}/${id}-${hash.toString(36)}.png`
}

async function firstIcon(folder: string): Promise<Uint8Array | null> {
  for (const root of ROOTS) {
    const res = await http.request({
      url: `${WEBSRV}/fs${root}/${folder}/icon0.png`,
      timeoutMs: 4000,
    })
    if (res.status === 200 && usableIcon(res.body)) return res.body
  }
  return null
}

/** The icons saved before. One whose file is gone is left out, so it is read again. */
async function savedIcons(): Promise<AppIcons> {
  const index = await readJson(INDEX, indexSchema, {})
  const there: AppIcons = {}
  for (const [id, path] of Object.entries(index)) {
    if (await fs.exists({ path }).catch(() => false)) there[id] = path
  }
  return there
}

export const readAppIcons = createServerFn({ method: 'GET' }).handler(savedIcons)

/**
 * Reads the console's own icons, one after the other, and resolves every icon
 * known afterwards. Meant to run once a session: a theme may have replaced them.
 * A console that does not answer keeps the icons from last time.
 */
export const fetchAppIcons = createServerFn({ method: 'POST' }).handler(
  async (): Promise<AppIcons> => {
    const known = await savedIcons()
    // On a desktop this address belongs to something else.
    if ((await system.info()).platform !== 'ps5') return known
    const next = { ...known }
    const stale: string[] = []
    try {
      // One short question first: a console without websrv costs one refused connection.
      await http.request({ url: `${WEBSRV}/version`, timeoutMs: 1500 })
      await fs.mkdir({ path: FOLDER })
      for (const app of STOCK_APPS) {
        const body = app.icon ? await firstIcon(app.icon) : null
        if (!body) continue
        const path = iconFile(app.id, body)
        const old = next[app.id]
        if (old === path) continue
        await fs.writeFile({ path, data: body })
        next[app.id] = path
        if (old) stale.push(old)
      }
    } catch (e) {
      console.warn('apps: the console did not hand over its icons', e)
    }
    if (Object.keys(next).some((id) => next[id] !== known[id])) await writeJson(INDEX, next)
    // Last, so the list never names a file that is gone.
    for (const path of stale) await fs.remove({ path }).catch(() => {})
    return next
  },
)
