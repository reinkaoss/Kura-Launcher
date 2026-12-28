import { beforeEach, expect, it, vi } from 'vitest'
import { byName, fileSize, location } from '../lib/game-files'

const request = vi.fn()
let path = '/data/homebrew'
vi.mock('./console', () => ({
  mounters: async () => ['http://127.0.0.1:10101/api/v1'],
  placeOf: async (titleId: string) => (titleId === 'demo' ? path : undefined),
}))
vi.mock('@prosperokit/native/server', () => ({
  http: { request },
  system: { info: async () => ({ platform: 'host' }) },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ validator: () => ({ handler: () => null }) }),
}))
const { folderPage } = await import('./game-files')
const reply = (data: unknown, status = 200) => ({
  status,
  body: new TextEncoder().encode(JSON.stringify(data)),
})
const read = (folder = location(path).folder, offset = 0) =>
  folderPage({ titleId: 'demo', path: folder, offset })
beforeEach(() => {
  path = '/data/homebrew'
  request.mockReset()
})

it.each(['title.exfat', 'title.FFPKG', 'title.ffpfs', 'title.ffpfsc', 'app.pkg', 'Debug Game.pkg'])(
  'opens the parent and selects %s',
  (name) => {
    expect(location(`/data/demo/${name}`)).toEqual({ folder: '/data/demo', selected: name })
    expect(location('/data/demo')).toEqual({ folder: '/data/demo', selected: undefined })
  },
)
it('uses offset plus the returned limit and orders folders before files across pages', async () => {
  request.mockImplementation(({ body }) => {
    const { offset } = JSON.parse(body)
    const names = offset ? ['Zulu', 'Alpha'] : Array.from({ length: 256 }, (_, i) => `item${i}`)
    return reply({
      path,
      offset,
      limit: 256,
      truncated: offset === 0,
      entries: names.map((name) => ({
        name,
        path: `${path}/${name}`,
        directory: offset === 256,
        size_bytes: 4096,
      })),
    })
  })
  const first = await read()
  expect(first?.next).toBe(256)
  const last = await read(path, first?.next)
  expect(last?.next).toBeUndefined()
  const list = [...(first?.entries ?? []), ...(last?.entries ?? [])].sort(byName)
  expect(list).toHaveLength(258)
  expect(list.slice(0, 2).map((e) => e.name)).toEqual(['Alpha', 'Zulu'])
  expect(fileSize(list[2]?.size)).toBe('4.0 KiB')
  expect(JSON.parse(request.mock.calls[1]?.[0].body).offset).toBe(256)
})
it('falls back on 403, encodes each segment, and never follows a link or file', async () => {
  path = '/user/app/Example #1 & 50%/app.pkg'
  const folder = location(path).folder
  request.mockResolvedValueOnce(reply({}, 403)).mockResolvedValueOnce(
    reply([
      { name: '..', mode: 'd' },
      { name: 'a/b', mode: 'd' },
      { name: 'Game 日本語?#', mode: 'm' },
      { name: 'link', mode: 'l' },
      { name: 'app.pkg', mode: '-', size: 700, mtime: 123 },
    ]),
  )
  const page = await read()
  expect(request.mock.calls[1]?.[0].url).toBe(
    'http://127.0.0.1:8080/fs/user/app/Example%20%231%20%26%2050%25/?fmt=json',
  )
  expect(page?.entries.map((e) => e.kind)).toEqual(['folder', 'link', 'file'])
  expect(page?.entries[2]).toMatchObject({ name: 'app.pkg', modified: 123, size: 700 })
  for (const invalid of [
    `${folder}/link`,
    `${folder}/app.pkg`,
    `${folder}/../x`,
    `${folder}/%2e%2e`,
    '/user/app',
  ])
    expect(await read(invalid)).toBeNull()
  expect(request).toHaveBeenCalledTimes(2)
  request.mockResolvedValueOnce(reply({}, 403)).mockResolvedValueOnce(reply([]))
  expect((await read(`${folder}/Game 日本語?#`))?.entries).toEqual([])
  expect(request.mock.calls[3]?.[0].url).toContain(
    'Game%20%E6%97%A5%E6%9C%AC%E8%AA%9E%3F%23/?fmt=json',
  )
})
it('handles unavailable websrv and refuses mismatched directory entries', async () => {
  request.mockResolvedValueOnce(reply({}, 403)).mockRejectedValueOnce(new Error('refused'))
  expect(await read()).toBeNull()
  request.mockResolvedValueOnce(
    reply({
      path,
      offset: 0,
      limit: 256,
      truncated: false,
      entries: [{ name: 'stray', directory: true, path: '/other' }],
    }),
  )
  expect((await read())?.entries).toEqual([])
  expect(await read('/other')).toBeNull()
  expect(request).toHaveBeenCalledTimes(3)
})

it('replaces a partial listing if the next request is refused', async () => {
  request
    .mockResolvedValueOnce(
      reply({
        path,
        offset: 0,
        limit: 256,
        truncated: true,
        entries: [{ name: 'a', path: `${path}/a`, directory: false }],
      }),
    )
    .mockResolvedValueOnce(reply({}, 403))
    .mockResolvedValueOnce(
      reply([
        { name: 'a', mode: '-' },
        { name: 'b', mode: '-' },
      ]),
    )
  const first = await read()
  const last = await read(path, first?.next)
  expect(last?.replace).toBe(true)
  expect(last?.entries.map((e) => e.name)).toEqual(['a', 'b'])
})

it('rejects an unknown title, an invalid saved path or a request outside the starting folder', async () => {
  expect(await folderPage({ titleId: 'unknown', path, offset: 0 })).toBeNull()
  expect(await read('/other')).toBeNull()
  path = '/bad/../game/app.pkg'
  expect(await read()).toBeNull()
  expect(request).not.toHaveBeenCalled()
})
