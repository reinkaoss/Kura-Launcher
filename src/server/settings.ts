import { createServerFn } from '@tanstack/react-start'
import { editsSchema, savedEditsSchema } from '../lib/games'
import { defaultSettings, settingsSchema } from '../lib/settings'
import { readJson, writeJson } from './files'
import { fs } from './gate'

const SETTINGS = 'data://settings.json'
const EDITS = 'data://edits.json'

export const MOVIE_MARKER = 'data://starting-movie.json'
let checkedMovie = false
export async function savedSettings() {
  const settings = await readJson(SETTINGS, settingsSchema, defaultSettings)
  if (!checkedMovie) {
    // A missing or unwritable marker must never prevent the library from opening.
    try {
      if (await fs.exists({ path: MOVIE_MARKER })) {
        const recovered = { ...settings, movingBackgrounds: false }
        await writeJson(SETTINGS, recovered)
        await fs.remove({ path: MOVIE_MARKER })
        checkedMovie = true
        return recovered
      }
      checkedMovie = true
    } catch {
      return { ...settings, movingBackgrounds: false }
    }
  }
  return settings
}

export const writeSettings = createServerFn({ method: 'POST' })
  .validator(settingsSchema)
  .handler(({ data }) => writeJson(SETTINGS, data))

/** What the player changed, by game. */
export const savedEdits = () => readJson(EDITS, savedEditsSchema, {})

export const writeEdits = createServerFn({ method: 'POST' })
  .validator(editsSchema)
  .handler(({ data }) => writeJson(EDITS, data))
