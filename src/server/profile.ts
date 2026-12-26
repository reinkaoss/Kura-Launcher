import { fs, http, system } from '@prosperokit/native/server'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { FALLBACK_NAME, PROFILE_NAME_LENGTH, type Profile, profileSchema } from '../lib/profile'
import { pngSize } from './apps'
import { imageType } from './covers'
import { readCache, writeJson } from './files'

/**
 * The name and the picture are in folders an app may not look in, but websrv
 * (ps5-payload-dev) serves any file on this address. It is only ever asked to read.
 */
const WEBSRV = 'http://127.0.0.1:8080/fs'
/** Everything asked for is on the console itself: an answer comes soon or not at all. */
const TIMEOUT_MS = 2000
const FOLDER = 'data://profile'
const FILE = 'data://profile.json'

/** `user`: whose it is, by the eight digits their folder on the console is called. */
const savedSchema = profileSchema.extend({ user: z.string() })
type Saved = z.infer<typeof savedSchema>

const MOST_BYTES = 4 << 20

/** Width and height, when `b` is a JPEG. */
function jpegSize(b: Uint8Array): [number, number] | null {
  if (imageType(b) !== 'jpg') return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // A row of parts, each with a marker and its length. A "start of frame" has the size.
  for (let at = 2; at + 9 <= b.length && b[at] === 0xff; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint8(at + 1)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [view.getUint16(at + 7), view.getUint16(at + 5)]
    }
  }
  return null
}

/** Only what can certainly be drawn is kept, whatever the file is called. */
export function usableAvatar(b: Uint8Array): boolean {
  const size = pngSize(b) ?? jpegSize(b)
  return b.length <= MOST_BYTES && size !== null && size.every((n) => n >= 32 && n <= 2048)
}

/** A name that changes with the picture: pictures are remembered by name. */
export function avatarFile(user: string, b: Uint8Array): string {
  let hash = 5381
  for (const byte of b) hash = ((hash * 33) ^ byte) >>> 0
  return `${FOLDER}/${user}-${hash.toString(36)}.${imageType(b)}`
}

/** The text in `username.dat`, which may be padded or end in a line break. */
export function userName(b: Uint8Array): string {
  const end = b.indexOf(0)
  const text = new TextDecoder().decode(end < 0 ? b : b.slice(0, end))
  return text.trim().slice(0, PROFILE_NAME_LENGTH)
}

/** A file on the console; `null` when it has no such file. Throws without websrv. */
async function read(path: string): Promise<Uint8Array | null> {
  const res = await http.request({ url: WEBSRV + path, timeoutMs: TIMEOUT_MS })
  return res.status === 200 ? res.body : null
}

const listing = z.array(z.object({ name: z.string(), mode: z.string() }))

/** The one person who has a folder on the console; `null` when there are several, or none. */
async function onlyUser(): Promise<string | null> {
  const body = await read('/user/home/?fmt=json')
  if (!body) return null
  const people = listing
    .parse(JSON.parse(new TextDecoder().decode(body)))
    // `m` is a folder as well, on another disk.
    .filter(({ name, mode }) => /^[dm]$/.test(mode) && /^[\da-f]{8}$/i.test(name))
  return people.length === 1 ? (people[0]?.name.toLowerCase() ?? null) : null
}

/** What was saved last time. A picture whose file is gone is left out. */
async function savedProfile(): Promise<Saved | null> {
  const saved = await readCache(FILE, savedSchema.nullable(), null)
  if (!saved?.avatar) return saved
  const there = await fs.exists({ path: saved.avatar }).catch(() => false)
  return there ? saved : { ...saved, avatar: undefined }
}

const shown = (saved: Saved | null): Profile | null =>
  saved && { name: saved.name, avatar: saved.avatar }

/** Who was signed in when the console was last asked. */
export const readProfile = createServerFn({ method: 'GET' }).handler(
  async (): Promise<Profile | null> => shown(await savedProfile()),
)

/**
 * Reads the name and the picture of `user` from the console and keeps them for the
 * next start. Without a number, the console's only user is meant. Meant to run once
 * a session. What the console does not say stays as it was; `null` when nothing is
 * known about this person.
 */
export const fetchProfile = createServerFn({ method: 'POST' })
  .validator(z.object({ user: z.number().int().nullable() }))
  .handler(async ({ data }): Promise<Profile | null> => {
    const saved = await savedProfile()
    // On a desktop this address belongs to something else.
    if ((await system.info()).platform !== 'ps5') return shown(saved)
    const asked = data.user === null ? null : (data.user >>> 0).toString(16).padStart(8, '0')
    // The name of whoever played last is worse than none.
    let next = asked === null || saved?.user === asked ? saved : null
    try {
      const user = asked ?? (await onlyUser())
      if (user === null) return shown(next)
      const known = saved?.user === user ? saved : null
      const text = await read(`/user/home/${user}/username.dat`)
      const name = (text && userName(text)) || known?.name || FALLBACK_NAME
      next = { user, name, avatar: known?.avatar }

      const picture = await read(
        `/system_data/priv/cache/profile/0x${user.toUpperCase()}/avatar.png`,
      )
      if (picture && usableAvatar(picture)) {
        const path = avatarFile(user, picture)
        // Also when the file is there but was cut short, for example by a crash.
        const file = await fs.stat({ path }).catch(() => null)
        if (file?.size !== picture.length) {
          await fs.mkdir({ path: FOLDER })
          await fs.writeFile({ path, data: picture })
        }
        next = { ...next, avatar: path }
      }
    } catch (e) {
      console.warn('profile: the console did not say who is signed in', e)
    }
    if (next && next !== saved) await keep(next, saved)
    return shown(next)
  })

/** Saves `next` in the place of `old`. Not being able to is no reason not to show it. */
async function keep(next: Saved, old: Saved | null): Promise<void> {
  try {
    if (next.user === old?.user && next.name === old.name && next.avatar === old.avatar) return
    await writeJson(FILE, next)
    // Last, so what is saved never names a file that is gone.
    if (old?.avatar && old.avatar !== next.avatar) await fs.remove({ path: old.avatar })
  } catch (e) {
    console.warn('profile: not saved', e)
  }
}
