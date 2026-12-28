import * as native from '@prosperokit/native/server'
import { settingsSchema } from '../lib/settings'

/**
 * The only way to files and the network. This app is a guest on a console that others
 * have set up: it writes to its own folder, asks what is running there and changes
 * none of it. Whatever is not listed here is refused, whoever asks.
 *
 * Three things do not come by here. Starting a game: `native/shelf/src/launcher.rs`. Reading
 * the sounds of the console: `native/shelf/src/console_files.rs`. And the small pictures to
 * choose a cover from, which the engine fetches by the addresses that `searchCovers` found; it
 * finds none while going online is switched off.
 */

type HttpRequest = Parameters<typeof native.http.request>[0]

/** `data://` is this app's own folder, which the system lets no other app see. */
function own(path: string): string {
  if (!path.startsWith('data://') || path.split('/').includes('..')) {
    throw new Error(`gate: ${path} is not this app's own file`)
  }
  return path
}

/** What may be asked on the console. Each of these only reads. */
const QUESTIONS: [method: string, url: RegExp][] = [
  // websrv: files of the console, and whether it is there at all.
  ['GET', /^http:\/\/127\.0\.0\.1:8080\/(fs\/|version$)/],
  // ShadowMountPlus, or who stands in for it: the list of games, for which it wants a POST, and
  // their icons. Also by the console's own address: see `here`.
  ['POST', /^http:\/\/127\.0\.0\.1:10101\/api\/v1\/games$/],
  ['GET', /^http:\/\/127\.0\.0\.1:10101\/api\/v1\/games\/icon\?title_id=[A-Z]{4}\d{5}$/],
  // Kraken Mount: what the home screen has behind a game.
  ['GET', /^http:\/\/127\.0\.0\.1:8097\/pic\/[A-Z]{4}\d{5}$/],
]

/** A site on the internet. The console and what else is in the home have no such name. */
const WEBSITE = /^https:\/\/([a-z\d-]+\.)+(?!local[:/])[a-z][a-z\d-]*(:\d+)?\//i

/** What belongs to PlayStation. */
const SONY = /^https:\/\/([a-z\d-]+\.)*(playstation|sony|sonyentertainmentnetwork)\.(com|net)[:/]/i

/**
 * Whether PlayStation's own sites may be asked for artwork. Not from a console: one with
 * homebrew on it is better off when it does not talk to them at all.
 */
export async function mayAskSony(): Promise<boolean> {
  return (await native.system.info()).platform !== 'ps5'
}

/**
 * Whether anything on the internet may be asked. Only while that is
 * switched on in Settings: the saved file decides, and without a good one the answer is no.
 */
export async function mayGoOnline(): Promise<boolean> {
  try {
    const text = await native.fs.readFile({ path: 'data://settings.json', encoding: 'utf8' })
    return settingsSchema.parse(JSON.parse(text)).onlineArt
  } catch {
    return false
  }
}

/**
 * The console's own address in the home network. By that one ShadowMountPlus is reached where
 * Kraken Mount stands in for it: that listens on 127.0.0.1 alone, and so in front of it.
 */
export async function ownAddress(): Promise<string | null> {
  if ((await native.system.info()).platform !== 'ps5') return null
  return native.custom.shelf.address().then(
    ({ ip }) => ip,
    () => null,
  )
}

const MOUNTS = /^http:\/\/([\d.]+)(?=:10101\/)/

/** The same question to 127.0.0.1, if it is one to ShadowMountPlus by the console's own address. */
async function here(url: string): Promise<string> {
  const ip = MOUNTS.exec(url)?.[1]
  return ip && ip === (await ownAddress()) ? url.replace(MOUNTS, 'http://127.0.0.1') : url
}

/** Only Steam's MP4 microtrailers. No arbitrary URL from the movie metadata. */
export const microtrailer =
  /^https:\/\/video(?:\.(?:akamai|fastly|cloudflare))?\.steamstatic\.com\/(?:store_trailers|store_item_assets\/steam\/apps)\/\d+(?:\/[a-zA-Z0-9_-]+){0,6}\/microtrailer\.mp4$/
const movies = /^https:\/\/store\.steampowered\.com\/api\/appdetails\?appids=\d+&filters=movies$/

async function isAllowed({ url, method = 'GET', body }: HttpRequest): Promise<boolean> {
  if (WEBSITE.test(url)) {
    if (method !== 'GET' || (SONY.test(url) && !(await mayAskSony()))) return false
    if (/microtrailer|\.mp4|filters=movies/i.test(url)) {
      if (body !== undefined || !(movies.test(url) || microtrailer.test(url))) return false
      try {
        const s = settingsSchema.parse(JSON.parse(await fs.readText('data://settings.json')))
        return s.onlineArt && s.movingBackgrounds && !s.reducedMotion
      } catch {
        return false
      }
    }
    return mayGoOnline()
  }
  if (/(^|\/)(\.|%2e){2}(\/|$|\?)/i.test(url)) return false
  const question = await here(url)
  return QUESTIONS.some(([m, u]) => m === method && u.test(question))
}

export const http = {
  request: async (args: HttpRequest) => {
    if (!(await isAllowed(args)))
      throw new Error(`gate: ${args.method ?? 'GET'} ${args.url} is not allowed`)
    return native.http.request(args)
  },
}

export const fs = {
  exists: async ({ path }: { path: string }) => native.fs.exists({ path: own(path) }),
  stat: async ({ path }: { path: string }) => native.fs.stat({ path: own(path) }),
  readClip: async (path: string) => {
    if (!/^data:\/\/clips\/[1-9]\d*\.mp4$/.test(path)) throw new Error('gate: invalid clip')
    return native.fs.readFile({ path: own(path) })
  },
  clips: async () => native.fs.readDir({ path: 'data://clips' }),
  readText: async (path: string) => native.fs.readFile({ path: own(path), encoding: 'utf8' }),
  writeFile: async ({ path, data }: { path: string; data: Uint8Array | string }) =>
    native.fs.writeFile({ path: own(path), data }),
  mkdir: async ({ path }: { path: string }) => native.fs.mkdir({ path: own(path) }),
  remove: async ({ path }: { path: string }) => native.fs.remove({ path: own(path) }),
  rename: async ({ from, to }: { from: string; to: string }) =>
    native.fs.rename({ from: own(from), to: own(to) }),
}
