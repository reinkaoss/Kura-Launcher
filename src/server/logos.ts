import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { isBusy } from '../lib/busy'
import { type Logos, SYSTEM_LOGOS, type SystemLogo } from '../lib/system-logos'
import { SYSTEM_IDS, type SystemId } from '../lib/systems'
import { commonsPicture, download, mustBeOnline, startLookUp } from './covers'
import { inTurn, readCache, writeJson } from './files'
import { fs } from './gate'
import { imageType, isDrawable } from './pictures'

const FOLDER = 'data://logos'
const INDEX = 'data://logos.json'
/** With where each came from, so that a better one takes its place in a later version. */
const indexSchema = z.record(
  z.string(),
  z.object({ from: z.string(), file: z.string().nullable() }),
)

/**
 * About twice as wide as it is shown: the engine leaves out pixels of a picture that it draws
 * much smaller, and thin letters fall apart.
 */
const addressOf = ({ from, ratio }: SystemLogo) => commonsPicture(from, ratio < 2 ? 120 : 250)

/** Every console logo looked for so far. Asks no network. */
export async function savedLogos(): Promise<Logos> {
  const index = await readCache(INDEX, indexSchema, {})
  const known = SYSTEM_IDS.flatMap((id): [SystemId, string | null][] => {
    const entry = index[id]
    const logo = SYSTEM_LOGOS[id]
    return entry && logo && entry.from === addressOf(logo) ? [[id, entry.file]] : []
  })
  return Object.fromEntries(known)
}

/**
 * Saves the logo of one console, once. `later`: Wikimedia gives each visitor only a few
 * pictures in a row, and this was one too many.
 */
export const fetchLogo = createServerFn({ method: 'POST' })
  .validator(z.object({ system: z.enum(SYSTEM_IDS) }))
  .handler(async ({ data }): Promise<{ file: string | null; later?: boolean }> => {
    const { system: id } = data
    const logo = SYSTEM_LOGOS[id]
    if (!logo) return { file: null }
    const from = addressOf(logo)
    const known = (await savedLogos())[id]
    if (known !== undefined) return { file: known }
    await mustBeOnline()
    startLookUp()
    let body: Uint8Array | null
    try {
      body = await download(from)
    } catch (e) {
      if (isBusy(e)) return { file: null, later: true }
      throw e
    }
    let file: string | null = null
    if (body && imageType(body) === 'png' && isDrawable(body)) {
      await fs.mkdir({ path: FOLDER })
      file = `${FOLDER}/${id}.png`
      await fs.writeFile({ path: file, data: body })
    }
    await inTurn(async () => {
      const index = await readCache(INDEX, indexSchema, {})
      await writeJson(INDEX, { ...index, [id]: { from, file } })
    })
    return { file }
  })
