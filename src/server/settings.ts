import { createServerFn } from '@tanstack/react-start'
import { editsSchema } from '../lib/games'
import { defaultSettings, settingsSchema } from '../lib/settings'
import { readJson, writeJson } from './files'

const SETTINGS = 'data://settings.json'
const EDITS = 'data://edits.json'

export const readSettings = createServerFn({ method: 'GET' }).handler(() =>
  readJson(SETTINGS, settingsSchema, defaultSettings),
)

export const writeSettings = createServerFn({ method: 'POST' })
  .validator(settingsSchema)
  .handler(({ data }) => writeJson(SETTINGS, data))

/** What the player changed, by game. */
export const readEdits = createServerFn({ method: 'GET' }).handler(() =>
  readJson(EDITS, editsSchema, {}),
)

export const writeEdits = createServerFn({ method: 'POST' })
  .validator(editsSchema)
  .handler(({ data }) => writeJson(EDITS, data))
