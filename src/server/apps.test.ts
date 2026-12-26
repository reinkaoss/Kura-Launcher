import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string | Uint8Array>()
const web = new Map<string, Uint8Array>()
const asked: string[] = []
let platform: 'ps5' | 'host' = 'ps5'
let websrv = true

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      files.set(path, data)
    },
    mkdir: async () => {},
    remove: async ({ path }: { path: string }) => {
      files.delete(path)
    },
  },
  http: {
    request: async ({ url }: { url: string }) => {
      asked.push(url)
      if (!websrv) throw new Error('connection refused')
      const body = web.get(url.replace('http://127.0.0.1:8080', ''))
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

const { fetchAppIcons, iconFile, savedIcons, usableIcon } = await import('./apps')
const { pngSize } = await import('./pictures')

function png(width: number, height: number, fill = 0): Uint8Array {
  const b = new Uint8Array(64).fill(fill)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, width)
  new DataView(b.buffer).setUint32(20, height)
  return b
}

const STORE = '/fs/mnt/rnps/apps/NPXS40047/appdb/default/icon0.png'
const STORE_SHIPPED = '/fs/system_ex/rnps/apps/NPXS40047/appdb/default/icon0.png'
const index = () =>
  JSON.parse(String(files.get('data://apps.json') ?? '{}')) as Record<string, string>

describe('app icons', () => {
  beforeEach(() => {
    files.clear()
    web.clear()
    asked.length = 0
    platform = 'ps5'
    websrv = true
  })

  it('keeps only pictures the shelf can draw', () => {
    expect(pngSize(png(512, 512))).toEqual([512, 512])
    expect(usableIcon(png(512, 512))).toBe(true)
    expect(usableIcon(png(16, 16)), 'too small to be an icon').toBe(false)
    expect(usableIcon(png(512, 9000))).toBe(false)
    expect(usableIcon(new TextEncoder().encode('<html>404 Not Found</html>'))).toBe(false)
    expect(usableIcon(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 'cut short').toBe(false)
  })

  it('reads each icon from the copy in use, or else the one the firmware came with', async () => {
    web.set(STORE_SHIPPED, png(512, 512))
    const icons = await fetchAppIcons()
    expect(Object.keys(icons)).toEqual(['NPXS40047'])
    expect(icons.NPXS40047).toBe(iconFile('NPXS40047', png(512, 512)))
    expect(files.has(icons.NPXS40047 ?? '')).toBe(true)
    expect(asked.indexOf(`http://127.0.0.1:8080${STORE}`)).toBeLessThan(
      asked.indexOf(`http://127.0.0.1:8080${STORE_SHIPPED}`),
    )
    expect(await savedIcons()).toEqual(icons)
    expect(
      asked.some((url) => url.includes('NPXS40008')),
      'Settings has no icon file',
    ).toBe(false)
  })

  it('swaps an icon a theme has replaced, and forgets the old file last', async () => {
    web.set(STORE, png(512, 512, 1))
    const before = (await fetchAppIcons()).NPXS40047 ?? ''
    web.set(STORE, png(512, 512, 2))
    const after = (await fetchAppIcons()).NPXS40047 ?? ''
    expect(after).not.toBe(before)
    expect(files.has(before)).toBe(false)
    expect(files.has(after)).toBe(true)
    expect(index().NPXS40047).toBe(after)
  })

  it('keeps the icons from last time when the console does not answer', async () => {
    web.set(STORE, png(512, 512))
    const icons = await fetchAppIcons()
    websrv = false
    asked.length = 0
    expect(await fetchAppIcons()).toEqual(icons)
    expect(asked, 'one question, then it gives up').toHaveLength(1)
    web.clear()
    websrv = true
    expect(await fetchAppIcons(), 'a missing file is not a reason to forget one').toEqual(icons)
  })

  it("asks nothing on a desktop, where the address is somebody else's", async () => {
    platform = 'host'
    web.set(STORE, png(512, 512))
    expect(await fetchAppIcons()).toEqual({})
    expect(asked).toHaveLength(0)
  })

  it('goes back to the drawing when a saved icon is gone, and reads it again', async () => {
    web.set('/fs/mnt/rnps/apps/NPXS40047/appdb/default/icon0.png', png(512, 512))
    const saved = (await fetchAppIcons()).NPXS40047 ?? ''
    expect(files.has(saved)).toBe(true)
    files.delete(saved)
    expect(await savedIcons()).toEqual({})
    expect((await fetchAppIcons()).NPXS40047).toBe(saved)
    expect(files.has(saved)).toBe(true)
  })
})
