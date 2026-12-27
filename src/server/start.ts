import { createServerFn } from '@tanstack/react-start'
import { writeJson } from './files'
import { fs } from './gate'

/**
 * There for as long as the 3D shelf or the sounds are being started. Found again at the next
 * start, it means the last one died or hung on the way, and the flat shelf without sounds is
 * the safe one to show.
 */
const MARKER = 'data://starting.json'

/**
 * Call before the 3D shelf or the sounds are started. `crashed`: the last start never finished. Rejects when
 * no marker can be left: a crash would go unnoticed then.
 */
export const beginStart = createServerFn({ method: 'POST' }).handler(
  async (): Promise<{ crashed: boolean }> => {
    let crashed = false
    try {
      // Only that it is there counts: a crash may have cut the file short.
      crashed = await fs.exists({ path: MARKER })
    } catch (e) {
      console.warn('start: the marker could not be looked for', e)
    }
    try {
      await writeJson(MARKER, { at: new Date().toISOString() })
    } catch (e) {
      console.warn('start: the marker could not be written', e)
      if (!crashed) throw e
    }
    return { crashed }
  },
)

/** Call once what was started has done its first work, and has gone on well for a while. */
export const endStart = createServerFn({ method: 'POST' }).handler(async (): Promise<void> => {
  try {
    if (await fs.exists({ path: MARKER })) await fs.remove({ path: MARKER })
  } catch (e) {
    console.warn('start: the marker could not be removed', e)
  }
})
