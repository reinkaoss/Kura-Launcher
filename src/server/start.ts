import { fs } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { writeJson } from './files'

/**
 * There for as long as the 3D shelf is being started. Found again at the next
 * start, it means the last one died or hung on the way, and the flat shelf is
 * the safe one to show.
 */
const MARKER = 'data://starting.json'

/** Call before the 3D shelf is started. `crashed`: the last start never finished. */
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
    }
    return { crashed }
  },
)

/** Call once the 3D shelf has been drawing for a few seconds. */
export const endStart = createServerFn({ method: 'POST' }).handler(async (): Promise<void> => {
  try {
    if (await fs.exists({ path: MARKER })) await fs.remove({ path: MARKER })
  } catch (e) {
    console.warn('start: the marker could not be removed', e)
  }
})
