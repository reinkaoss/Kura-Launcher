import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string | Uint8Array>()
/** What is behind each address; an error for a program that does not answer. */
const web = new Map<string, Uint8Array | Error>()
const asked: string[] = []
let platform = 'ps5'
const smaller = vi.fn(async (_: { png: Uint8Array; width: number; height: number }) => SMALL)

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
const SMALL = new Uint8Array([0xff, 0xd8, 1])
const KRAKEN = 'http://127.0.0.1:8097/pic'
const APPMETA = 'http://127.0.0.1:8080/fs/user/appmeta'

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) =>
      files.set(path, data),
    mkdir: async () => {},
    remove: async ({ path }: { path: string }) => files.delete(path),
    rename: async ({ from, to }: { from: string; to: string }) => {
      files.set(to, files.get(from) ?? '')
      files.delete(from)
    },
  },
  http: {
    request: async ({ url, method = 'GET' }: { url: string; method?: string }) => {
      expect(method, 'nothing but reading').toBe('GET')
      asked.push(url)
      const service = [...web].find(([at]) => url.startsWith(at) && web.get(at) instanceof Error)
      if (service) throw service[1]
      const body = web.get(url)
      return { status: body ? 200 : 404, body: body ?? new TextEncoder().encode('not found') }
    },
  },
  system: { info: async () => ({ platform, titleId: 'PPSA91671' }) },
  custom: { shelf: { smaller, address: async () => ({ ip: null }) } },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))

let look: (titleId: string) => Promise<string | null>
let savedInstalled: typeof import('./console').savedInstalled

describe("the console's own backgrounds", () => {
  beforeEach(async () => {
    files.clear()
    web.clear()
    asked.length = 0
    platform = 'ps5'
    smaller.mockClear()
    // Which programs are silent is remembered until the next start.
    vi.resetModules()
    const { fetchScene } = await import('./scenes')
    ;({ savedInstalled } = await import('./console'))
    look = (titleId) => fetchScene({ data: { titleId } })
  })

  it('come from Kraken Mount, and are kept as large as the screen', async () => {
    const game = { titleId: 'PPSA28997', name: 'Sons of Sparta', system: 'ps5' }
    files.set('data://installed.json', JSON.stringify([game]))
    web.set(`${KRAKEN}/PPSA28997`, PNG)
    expect(await look('PPSA28997')).toBe('data://scenes/PPSA28997.jpg')
    expect(asked).toEqual([`${KRAKEN}/PPSA28997`])
    expect(smaller).toHaveBeenCalledWith({ png: PNG, width: 1920, height: 1080 })
    expect(files.get('data://scenes/PPSA28997.jpg')).toBe(SMALL)
    expect(await savedInstalled(), 'the next start has it').toEqual([
      { ...game, scene: 'data://scenes/PPSA28997.jpg' },
    ])
  })

  it('come from websrv too, for a PS4 game the one that its home screen shows', async () => {
    web.set(`${APPMETA}/external/CUSA00004/pic0.png`, PNG)
    web.set(`${APPMETA}/external/CUSA00004/pic1.png`, new Uint8Array([...PNG, 4]))
    expect(await look('CUSA00004')).toBe('data://scenes/CUSA00004.jpg')
    expect(asked.at(-1)).toBe(`${APPMETA}/external/CUSA00004/pic1.png`)
    web.set(`${APPMETA}/PPSA00001/pic0.png`, PNG)
    expect(await look('PPSA00001')).toBe('data://scenes/PPSA00001.jpg')
  })

  it('are looked for at the next place when one cannot be shown', async () => {
    web.set(`${KRAKEN}/PPSA00001`, new TextEncoder().encode('<html>'))
    web.set(`${APPMETA}/PPSA00001/pic0.png`, PNG)
    web.set(`${APPMETA}/PPSA00001/pic1.png`, PNG)
    smaller.mockRejectedValueOnce(new Error('its lines are not in order'))
    expect(await look('PPSA00001')).toBe('data://scenes/PPSA00001.jpg')
    expect(asked.at(-1)).toBe(`${APPMETA}/PPSA00001/pic1.png`)
  })

  it('are not there for every game', async () => {
    expect(await look('PPSA00001')).toBeNull()
    expect(files.size).toBe(0)
  })

  it('leave a program alone that does not answer', async () => {
    web.set('http://127.0.0.1:8080/', new Error('connection refused'))
    web.set(`${KRAKEN}/PPSA00001`, PNG)
    expect(await look('CUSA00004')).toBeNull()
    expect(asked).toHaveLength(2)
    expect(await look('PPSA00002')).toBeNull()
    expect(asked, 'only Kraken Mount is asked').toHaveLength(3)
    expect(await look('PPSA00001')).toBe('data://scenes/PPSA00001.jpg')
  })

  it('are not asked for on a desktop', async () => {
    platform = 'host'
    expect(await look('PPSA28997')).toBeNull()
    expect(asked).toEqual([])
  })
})
