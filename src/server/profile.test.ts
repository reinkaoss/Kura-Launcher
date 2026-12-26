import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chosenName } from '../lib/profile'

const files = new Map<string, string | Uint8Array>()
const web = new Map<string, Uint8Array>()
const asked: string[] = []
let platform: 'ps5' | 'host' = 'ps5'
let websrv = true
let full = false

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    stat: async ({ path }: { path: string }) => {
      const file = files.get(path)
      if (file === undefined) throw new Error('no such file')
      return { isDir: false, size: file.length, mtimeMs: 0 }
    },
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      if (full) throw new Error('no space left')
      files.set(path, data)
    },
    mkdir: async () => {},
    remove: async ({ path }: { path: string }) => {
      files.delete(path)
    },
  },
  http: {
    request: async ({ url, method }: { url: string; method?: string }) => {
      expect(method, 'the console is only read').toBeUndefined()
      const path = url.replace('http://127.0.0.1:8080/fs', '')
      asked.push(path)
      if (!websrv) throw new Error('connection refused')
      const body = web.get(path)
      return { status: body ? 200 : 404, body: body ?? new TextEncoder().encode('<html>404') }
    },
  },
  system: { info: async () => ({ platform, titleId: 'PPSA91671' }) },
}))
// The server functions run in this process on the console too.
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = {
      validator: () => fn,
      handler: (run: unknown) => run,
    }
    return fn
  },
}))

const { avatarFile, fetchProfile, readProfile, usableAvatar, userName } = await import('./profile')

const text = (s: string) => new TextEncoder().encode(s)

function png(width: number, height: number, fill = 0): Uint8Array {
  const b = new Uint8Array(64).fill(fill)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, width)
  new DataView(b.buffer).setUint32(20, height)
  return b
}

/** A JPEG as cameras write it: a part to skip, then the one with the size. */
function jpeg(width: number, height: number): Uint8Array {
  const b = new Uint8Array(64)
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 16])
  b.set([0xff, 0xc0, 0, 17, 8], 20)
  new DataView(b.buffer).setUint16(25, height)
  new DataView(b.buffer).setUint16(27, width)
  return b
}

const ANNA = 0x1a2b3c4d
const NAME = '/user/home/1a2b3c4d/username.dat'
const PICTURE = '/system_data/priv/cache/profile/0x1A2B3C4D/avatar.png'
const HOMES = '/user/home/?fmt=json'
const BEN = 0x1000000f

const homes = (...entries: [name: string, mode: string][]) =>
  text(JSON.stringify(entries.map(([name, mode]) => ({ name, mode, mtime: 0, size: 0 }))))
const fetch = (user: number | null) => fetchProfile({ data: { user } })

describe('profile', () => {
  beforeEach(() => {
    files.clear()
    web.clear()
    asked.length = 0
    platform = 'ps5'
    websrv = true
    full = false
  })

  it('reads a name however the console ended it', () => {
    expect(userName(text('Anna'))).toBe('Anna')
    expect(userName(text('Anna\r\n'))).toBe('Anna')
    expect(userName(text('Anna\0\0\0rubbish'))).toBe('Anna')
    expect(userName(text('Zoë\n\0'))).toBe('Zoë')
    expect(userName(new Uint8Array(16))).toBe('')
  })

  it('keeps only pictures that can be drawn', () => {
    expect(usableAvatar(png(440, 440))).toBe(true)
    expect(usableAvatar(jpeg(440, 440)), 'a JPEG that is called .png').toBe(true)
    expect(usableAvatar(png(8, 8))).toBe(false)
    expect(usableAvatar(png(440, 9000))).toBe(false)
    expect(usableAvatar(jpeg(9000, 440))).toBe(false)
    expect(usableAvatar(jpeg(440, 440).slice(0, 24)), 'cut short').toBe(false)
    expect(usableAvatar(text('<html>404 Not Found</html>'))).toBe(false)
    expect(avatarFile('1a2b3c4d', jpeg(440, 440))).toMatch(/^data:\/\/profile\/1a2b3c4d-\w+\.jpg$/)
  })

  it('reads who is signed in, and knows them at the next start', async () => {
    web.set(NAME, text('Anna\0'))
    web.set(PICTURE, png(440, 440))
    expect(await readProfile()).toBeNull()
    const profile = await fetch(ANNA)
    expect(profile).toEqual({ name: 'Anna', avatar: avatarFile('1a2b3c4d', png(440, 440)) })
    expect(files.has(profile?.avatar ?? '')).toBe(true)
    expect(asked, 'nothing else is asked for').toEqual([NAME, PICTURE])
    expect(await readProfile()).toEqual(profile)
  })

  it('takes a number the console counts as negative', async () => {
    web.set('/user/home/fffffff0/username.dat', text('Anna'))
    expect((await fetch(-16))?.name).toBe('Anna')
  })

  it('swaps a picture that was changed, and forgets the old file', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440, 1))
    const before = (await fetch(ANNA))?.avatar ?? ''
    web.set(PICTURE, png(440, 440, 2))
    const after = (await fetch(ANNA))?.avatar ?? ''
    expect(after).not.toBe(before)
    expect(files.has(before)).toBe(false)
    expect(files.has(after)).toBe(true)
  })

  it('keeps what it knew when the console does not answer', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440))
    const profile = await fetch(ANNA)
    websrv = false
    asked.length = 0
    expect(await fetch(ANNA)).toEqual(profile)
    expect(asked, 'one question, then it gives up').toHaveLength(1)
    expect(await fetch(null)).toEqual(profile)
    websrv = true
    web.clear()
    expect(await fetch(ANNA), 'a missing file is not a reason to forget one').toEqual(profile)
  })

  it('never shows one person as another', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440))
    await fetch(ANNA)
    websrv = false
    expect(await fetch(BEN)).toBeNull()
    expect((await readProfile())?.name, 'Anna is not forgotten for that').toBe('Anna')
    websrv = true
    web.set('/user/home/1000000f/username.dat', text('Ben'))
    expect(await fetch(BEN)).toEqual({ name: 'Ben', avatar: undefined })
    expect([...files.keys()], "Anna's picture went with her").toEqual(['data://profile.json'])
  })

  it('finds the only user of a console that does not say who is signed in', async () => {
    web.set(HOMES, homes(['.', 'd'], ['1A2B3C4D', 'm'], ['notes.txt', '-'], ['deadbeef', '-']))
    web.set(NAME, text('Anna'))
    expect((await fetch(null))?.name).toBe('Anna')
  })

  it('does not guess between several users', async () => {
    web.set(HOMES, homes(['1a2b3c4d', 'd'], ['1000000f', 'd']))
    web.set(NAME, text('Anna'))
    expect(await fetch(null)).toBeNull()
    expect(asked).toEqual([HOMES])
  })

  it('goes back to the letter when the saved picture is gone, and reads it again', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440))
    const saved = (await fetch(ANNA))?.avatar ?? ''
    files.delete(saved)
    expect(await readProfile()).toEqual({ name: 'Anna', avatar: undefined })
    expect((await fetch(ANNA))?.avatar).toBe(saved)
    expect(files.has(saved)).toBe(true)
  })

  it('writes a picture again whose file was cut short', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440))
    const saved = (await fetch(ANNA))?.avatar ?? ''
    files.set(saved, new Uint8Array(0))
    expect((await fetch(ANNA))?.avatar).toBe(saved)
    expect(files.get(saved)).toEqual(png(440, 440))
  })

  it('shows the name although nothing can be saved', async () => {
    web.set(NAME, text('Anna'))
    web.set(PICTURE, png(440, 440))
    full = true
    expect(await fetch(ANNA)).toEqual({ name: 'Anna', avatar: undefined })
  })

  it("asks nothing on a desktop, where the address is somebody else's", async () => {
    platform = 'host'
    web.set(HOMES, homes(['1a2b3c4d', 'd']))
    expect(await fetch(null)).toBeNull()
    expect(asked).toHaveLength(0)
  })

  it("saves a name of your own, and not the console's", () => {
    const own = { name: 'Anna' }
    expect(chosenName('  Queen A ', own)).toBe('Queen A')
    expect(chosenName('Anna', own)).toBe('')
    expect(chosenName(' ', own)).toBe('')
    expect(chosenName('Player', null), 'the fallback is no name of your own').toBe('')
    expect(chosenName('A name that is far too long', own)).toBe('A name that is far t')
  })
})
