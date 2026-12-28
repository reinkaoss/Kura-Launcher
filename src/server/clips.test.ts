import { beforeEach, expect, it, vi } from 'vitest'
import { defaultSettings } from '../lib/settings'

const files = new Map<string, string | Uint8Array>()
const request = vi.fn()
const feed = vi.fn(async () => true)
const list = vi.fn(async (): Promise<{ name: string; size: number; isDir: boolean }[]> => [])
const remove = vi.fn(async ({ path }: { path: string }) => files.delete(path))
vi.mock('@prosperokit/native/server', () => ({
  custom: { video: { feed } },
  http: { request },
  system: { info: async () => ({ platform: 'ps5' }) },
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) =>
      files.set(path, data),
    stat: async ({ path }: { path: string }) => ({ size: files.get(path)?.length }),
    mkdir: async () => {},
    readDir: list,
    remove,
  },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))
const { prepare, storeClip } = await import('./clips')
const { resetSources } = await import('./covers')
const { MOVIE_MARKER } = await import('./settings')
const settings = (overrides = {}) =>
  files.set(
    'data://settings.json',
    JSON.stringify({ onlineArt: true, movingBackgrounds: true, ...overrides }),
  )
const answer = (value: unknown, status = 200) => ({
  status,
  body: new TextEncoder().encode(JSON.stringify(value)),
})
let serial = 0
beforeEach(() => {
  serial++
  files.clear()
  resetSources()
  request.mockReset()
  feed.mockClear()
  remove.mockClear()
  settings()
})
async function run() {
  for (let i = 0; i < 6; i++) {
    const value = await prepare({ id: `1-${serial}`, system: 'ps5', title: 'Sample One' })
    if (value !== 'again') return value
  }
  throw new Error('Lookup did not finish')
}
const match = () => answer({ items: [{ id: 7, name: 'Sample One' }] })
it('recovers from an interrupted start before making a request', async () => {
  files.set(MOVIE_MARKER, '{')
  expect(await run()).toBe(false)
  expect(files.has(MOVIE_MARKER)).toBe(false)
  expect(JSON.parse(String(files.get('data://settings.json'))).movingBackgrounds).toBe(false)
  expect(request).not.toHaveBeenCalled()
})
it.each([{ movingBackgrounds: false }, { reducedMotion: true }, { onlineArt: false }])(
  'defaults off and skips the network for %j',
  async (flags) => {
    expect(defaultSettings.movingBackgrounds).toBe(false)
    settings(flags)
    expect(await run()).toBe(false)
    expect(request).not.toHaveBeenCalled()
    expect(feed).not.toHaveBeenCalled()
  },
)
it('ignores a different game and remembers the miss', async () => {
  request.mockResolvedValueOnce(answer({ items: [{ id: 7, name: 'Sample Two' }] }))
  expect(await run()).toBe(false)
  resetSources()
  expect(await run()).toBe(false)
  expect(request).toHaveBeenCalledTimes(1)
})
it('remembers a title without movies', async () => {
  request
    .mockResolvedValueOnce(match())
    .mockResolvedValueOnce(answer({ 7: { success: true, data: { movies: [] } } }))
  expect(await run()).toBe(false)
  expect(await run()).toBe(false)
  expect(request).toHaveBeenCalledTimes(2)
})
it('tries the playlist folder before the old address and reuses cached bytes offline', async () => {
  const bytes = new TextEncoder().encode('0000ftypdemo')
  request
    .mockResolvedValueOnce(match())
    .mockResolvedValueOnce(
      answer({
        7: {
          success: true,
          data: {
            movies: [
              {
                id: 55,
                hls_h264: 'https://video.fastly.steamstatic.com/store_trailers/7/abc/master.m3u8',
              },
            ],
          },
        },
      }),
    )
    .mockResolvedValueOnce(answer({}, 404))
    .mockResolvedValueOnce({ status: 200, body: bytes })
  expect(await run()).toBe(true)
  expect(request.mock.calls[2]?.[0].url).toContain('/7/abc/microtrailer.mp4')
  expect(request.mock.calls[3]?.[0].url).toContain('/55/microtrailer.mp4')
  expect(files.has(MOVIE_MARKER)).toBe(true)
  settings({ onlineArt: false })
  expect(await run()).toBe(true)
  expect(request).toHaveBeenCalledTimes(4)
  expect(feed).toHaveBeenCalledTimes(2)
})
it('rejects broken data and does not trust a foreign playlist host', async () => {
  request
    .mockResolvedValueOnce(match())
    .mockResolvedValueOnce(
      answer({
        7: {
          success: true,
          data: { movies: [{ id: 55, hls_h264: 'https://example.org/master.m3u8' }] },
        },
      }),
    )
    .mockResolvedValueOnce(answer('broken'))
  expect(await run()).toBe(false)
  expect(request.mock.calls[2]?.[0].url).toContain('video.akamai.steamstatic.com')
  expect(feed).not.toHaveBeenCalled()
})
it('removes the least recently used clip first when exceeding the limit', async () => {
  list.mockResolvedValueOnce(
    Array.from({ length: 40 }, (_, i) => ({
      name: `${i + 1}.mp4`,
      size: 5 * 1024 * 1024,
      isDir: false,
    })),
  )
  await storeClip(
    Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [String(i), { app: i + 1, used: 50 - i }]),
    ),
    44,
    new Uint8Array(1),
  )
  expect(remove.mock.calls).toEqual([[{ path: 'data://clips/40.mp4' }]])
})
