import { custom, system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { systemOf } from '../lib/games'
import { remember, SCENES, sceneOf } from './console'
import { fs, http } from './gate'
import { imageType } from './pictures'

/**
 * Two programs that hand out what the console's own home screen has behind a game. Each is on
 * the console itself, and only asked to read.
 */
const KRAKEN = 'http://127.0.0.1:8097'
const WEBSRV = 'http://127.0.0.1:8080'
/** Where the console keeps the pictures of a title; the second is for one on another drive. */
const FOLDERS = ['/user/appmeta', '/user/appmeta/external']

/** Some are 12 MB. */
const TIMEOUT_MS = 5000
const MOST_BYTES = 24 << 20
const [WIDTH, HEIGHT] = [1920, 1080]

/** Those that did not answer, which costs time. They are left alone until the next start. */
const silent = new Set<string>()

/** Everywhere it may be, the likeliest first. */
function placesOf(titleId: string): [service: string, path: string][] {
  const saved = (name: string) =>
    FOLDERS.map((folder): [string, string] => [WEBSRV, `/fs${folder}/${titleId}/${name}.png`])
  const kraken: [string, string] = [KRAKEN, `/pic/${titleId}`]
  // The home screen has the second one behind a PS4 game. The first is for while it starts.
  return systemOf(titleId, 'unknown') === 'ps4'
    ? [...saved('pic1'), ...saved('pic0'), kraken]
    : [kraken, ...saved('pic0'), ...saved('pic1')]
}

async function read(titleId: string): Promise<Uint8Array | null> {
  for (const [service, path] of placesOf(titleId)) {
    if (silent.has(service)) continue
    const url = service + path
    const answer = await http.request({ url, timeoutMs: TIMEOUT_MS }).catch((e: unknown) => {
      console.warn(`scenes: no answer about ${path}`, e)
      silent.add(service)
    })
    if (answer?.status !== 200) continue
    const { body } = answer
    if (imageType(body) !== 'png' || body.length > MOST_BYTES) continue
    try {
      return await custom.shelf.smaller({ png: body, width: WIDTH, height: HEIGHT })
    } catch (e) {
      console.warn(`scenes: ${path} could not be read`, e)
    }
  }
  return null
}

/**
 * Gets the picture that the console's own home screen has behind this game, and saves it as
 * large as the screen. Resolves its file, or `null` when there is none. Asks no network.
 */
export const fetchScene = createServerFn({ method: 'POST' })
  .validator(z.object({ titleId: z.string().regex(/^[A-Z]{4}\d{5}$/) }))
  .handler(async ({ data: { titleId } }): Promise<string | null> => {
    // On a desktop these addresses are somebody else's.
    if ((await system.info()).platform !== 'ps5') return null
    const picture = await read(titleId)
    if (!picture) return null
    await fs.mkdir({ path: SCENES })
    const scene = sceneOf(titleId)
    await fs.writeFile({ path: scene, data: picture })
    await remember({ [titleId]: { scene } })
    return scene
  })
