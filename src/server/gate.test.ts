import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let platform = 'ps5'
let settings: string | undefined
const done = vi.fn(async (_: unknown) => ({ status: 200 }))
vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: done,
    stat: done,
    readFile: async () => {
      if (settings === undefined) throw new Error('no such file')
      return settings
    },
    writeFile: done,
    mkdir: done,
    remove: done,
    rename: done,
  },
  http: { request: done },
  system: { info: async () => ({ platform }) },
}))

const { fs, http } = await import('./gate')

beforeEach(() => {
  done.mockClear()
  platform = 'ps5'
  settings = '{"onlineArt":true}'
})

describe('files', () => {
  it('are kept in the folder of the app', async () => {
    await fs.writeFile({ path: 'data://edits.json', data: '{}' })
    await fs.remove({ path: 'data://covers/a..b.png' })
    expect(done).toHaveBeenCalledTimes(2)
  })

  it.each(['/data/etaHEN/config.ini', '/user/app/PPSA01234', 'app0://x', 'data://../x', ''])(
    'are never touched at %j',
    async (path) => {
      await expect(fs.writeFile({ path, data: '' })).rejects.toThrow('gate')
      await expect(fs.remove({ path })).rejects.toThrow('gate')
      await expect(fs.mkdir({ path })).rejects.toThrow('gate')
      await expect(fs.rename({ from: 'data://x', to: path })).rejects.toThrow('gate')
      await expect(fs.rename({ from: path, to: 'data://x' })).rejects.toThrow('gate')
      expect(done).not.toHaveBeenCalled()
    },
  )
})

describe('requests', () => {
  const websrv = 'http://127.0.0.1:8080'
  const mounts = 'http://127.0.0.1:10101/api/v1'

  it.each([
    ['GET', `${websrv}/fs/user/home/?fmt=json`],
    ['GET', `${websrv}/version`],
    ['POST', `${mounts}/games`],
    ['GET', `${mounts}/games/icon?title_id=PPSA01234`],
    ['GET', 'https://store.steampowered.com/api/storesearch/?term=a..b'],
    ['GET', 'https://cdn2.steamgriddb.com/grid/1.png'],
  ] as const)('may ask: %s %s', async (method, url) => {
    await http.request({ method, url })
    expect(done).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['GET', `${websrv}/launch?titleId=PPSA01234`],
    ['GET', `${websrv}/hbldr?path=/data/x.elf`],
    ['GET', `${websrv}/fs/../launch?titleId=PPSA01234`],
    ['GET', `${websrv}/fs/%2e%2e/launch`],
    ['POST', `${websrv}/fs/data/x`],
    ['POST', `${mounts}/games/unmount`],
    ['POST', `${mounts}/config`],
    ['GET', `${mounts}/games/icon?title_id=PPSA01234&x=/data`],
    ['GET', `${mounts}/games/icon?title_id=../../config`],
    ['GET', 'http://127.0.0.1:9021/'],
    ['GET', 'http://localhost:8080/fs/'],
    ['GET', 'https://localhost/x'],
    ['GET', 'https://127.0.0.1/x'],
    ['GET', 'https://192.168.1.5/x'],
    ['GET', 'https://nas.local/x'],
    ['GET', 'https://example.com@127.0.0.1/x'],
    ['POST', 'https://example.com/x'],
  ] as const)('may not: %s %s', async (method, url) => {
    await expect(http.request({ method, url })).rejects.toThrow('gate')
    expect(done).not.toHaveBeenCalled()
  })
})

describe('the internet', () => {
  const url = 'https://store.steampowered.com/x'

  it.each([undefined, '{}', '{"onlineArt":false}', '{"onlineArt":"yes"}', '{"onlineArt":tr'])(
    'is not asked from a console with these settings: %s',
    async (text) => {
      settings = text
      await expect(http.request({ url })).rejects.toThrow('gate')
      expect(done).not.toHaveBeenCalled()
      // The console itself still is.
      await http.request({ url: 'http://127.0.0.1:8080/version' })
      expect(done).toHaveBeenCalledTimes(1)
    },
  )

  it('is always asked by the desktop preview', async () => {
    settings = undefined
    platform = 'host'
    await http.request({ url })
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe("PlayStation's own sites", () => {
  it.each([
    'https://store.playstation.com/x',
    'https://image.api.playstation.com/x.png',
    'https://vulcan.dl.playstation.net/x.png',
    'https://PlayStation.com/x',
  ])('are asked on a desktop only: %s', async (url) => {
    await expect(http.request({ url })).rejects.toThrow('gate')
    expect(done).not.toHaveBeenCalled()
    platform = 'host'
    await http.request({ url })
    expect(done).toHaveBeenCalledTimes(1)
  })
})

/** Every source file below `dir` that is no test, by path. */
function sources(dir: string, kind: RegExp): Map<string, string> {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name).replaceAll('\\', '/'))
    .filter((path) => kind.test(path) && !/\.test\.tsx?$|\/target\//.test(path))
  return new Map(files.map((path) => [path, readFileSync(path, 'utf8')]))
}

/** The files whose text has `pattern` in it. */
const having = (files: Map<string, string>, pattern: RegExp) =>
  [...files].flatMap(([path, text]) => (pattern.test(text) ? [path] : [])).sort()

describe('the way around the gate', () => {
  const app = sources('src', /\.tsx?$/)
  // The tests of a Rust file come last in it.
  const rust = new Map(
    [...sources('native/shelf/src', /\.rs$/), ...sources('native/shelf/render/src', /\.rs$/)].map(
      ([path, text]) => [path, text.split('#[cfg(test)]')[0] ?? ''],
    ),
  )

  it('is taken by nothing in the app', () => {
    const imports =
      /import\s*(\{[^}]*\b(fs|http)\b[^}]*\}|\*\s*as\s+\w+)\s*from\s*'@prosperokit\/native(\/server)?'/
    expect(having(app, imports)).toEqual(['src/server/gate.ts'])
    expect(
      having(app, /import\s*\{[^}]*\b(fs|http)\b[^}]*\}\s*from\s*'@prosperokit\/native\/client'/),
    ).toEqual([])
    expect(having(app, /native\.(fs|http)\./)).toEqual(['src/server/gate.ts'])
    expect(having(app, /(^|[^\w.])fetch\(|XMLHttpRequest|WebSocket/)).toEqual([])
  })

  it('is taken by the launcher alone, and only when a game is started', () => {
    expect(having(app, /custom\.launcher/)).toEqual(['src/routes/index.tsx'])
    expect(app.get('src/routes/index.tsx')?.match(/custom\.launcher/g)).toHaveLength(1)
    expect(having(rust, /TcpStream|UdpSocket|launch\.elf/)).toEqual([
      'native/shelf/src/launcher.rs',
    ])
  })

  it('is not open to native code either', () => {
    expect(rust.size).toBeGreaterThan(5)
    expect(having(rust, /std::(fs|process)|fs\s*\.\s*(write|remove|rename|mkdir)/)).toEqual([])
  })
})
