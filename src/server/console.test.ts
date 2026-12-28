import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string | Uint8Array>()
let reply: unknown
let status = 200
/** How long the console takes for the list. */
let takes = 0
let icon: Uint8Array | undefined
/** The console's address in the home network. ShadowMountPlus answers there with `reply`. */
let own: string | null = null
/** What the one in front of it on 127.0.0.1 answers then, or an error. */
let front: unknown
const asked: string[] = []
let full = false
/** A PNG of this size, or as much of one as is looked at. */
function png(across: number): Uint8Array {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47])
  new DataView(b.buffer).setUint32(16, across)
  new DataView(b.buffer).setUint32(20, across)
  return b
}

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    stat: async ({ path }: { path: string }) => {
      const file = files.get(path)
      if (file === undefined) throw new Error('no such file')
      return { size: file.length }
    },
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      if (full) throw new Error('disk full')
      files.set(path, data)
    },
    mkdir: async () => {},
    remove: async ({ path }: { path: string }) => files.delete(path),
  },
  http: {
    request: async ({ url, timeoutMs }: { url: string; timeoutMs: number }) => {
      if (own && url.startsWith('http://127.0.0.1:')) {
        if (front instanceof Error) throw front
        const text = url.includes('/icon?') ? { status: 2 } : front
        return {
          status: url.includes('/icon?') ? 404 : 200,
          body: new TextEncoder().encode(JSON.stringify(text)),
        }
      }
      if (reply === undefined) throw new Error('connection refused')
      if (url.includes('/icon?')) {
        asked.push(url)
        return { status: icon ? 200 : 404, body: icon ?? new Uint8Array() }
      }
      if (takes > timeoutMs) throw new Error('timed out')
      return { status, body: new TextEncoder().encode(JSON.stringify(reply)) }
    },
  },
  system: { info: async () => ({ platform: 'ps5', titleId: 'PPSA91671' }) },
  custom: { shelf: { address: async () => ({ ip: own }) } },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))

const { fetchIcons, fetchInstalled, savedInstalled } = await import('./console')

describe('installed games', () => {
  beforeEach(() => {
    files.clear()
    full = false
    status = 200
    takes = 0
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    icon = png(512)
    asked.length = 0
    own = null
    vi.spyOn(console, 'info').mockImplementation(() => {})
    reply = {
      status: 0,
      games: [
        { title_id: 'PPSA01234', title_name: 'Astro', platform: 'ps5', installed: true },
        { title_id: 'CUSA00001', title_name: '', platform: 'ps4', installed: true },
        { title_id: 'PPSA05555', title_name: 'Deleted', platform: 'ps5', installed: false },
        { title_id: 'PPSA91671', title_name: 'This app', platform: 'ps5', installed: true },
      ],
    }
  })

  it('retains valid locations across duplicate lists and a restart', async () => {
    own = '192.168.0.5'
    front = {
      status: 0,
      games: [
        { title_id: 'PPSA01234', path: '/data/games/example.ffpkg' },
        { title_id: 'CUSA00001', path: '/user/app/../x' },
      ],
    }
    const games = await fetchInstalled()
    expect(games?.[0]?.path).toBe('/data/games/example.ffpkg')
    expect(games?.[1]?.path).toBeUndefined()
    expect(await savedInstalled()).toEqual(games)
  })
  it('lists what is installed, without this app, and keeps the list', async () => {
    const games = await fetchInstalled()
    expect(games?.map((g) => [g.name, g.system])).toEqual([
      ['Astro', 'ps5'],
      ['CUSA00001', 'ps4'],
    ])
    expect(await savedInstalled()).toEqual(games)
  })

  it('leaves the saved list alone when the console does not answer', async () => {
    const games = await fetchInstalled()
    for (const bad of [undefined, { status: 1 }, 'nonsense']) {
      reply = bad
      expect(await fetchInstalled()).toBeNull()
    }
    expect(await savedInstalled()).toEqual(games)
  })

  it('has patience with a console that has many games to look up', async () => {
    takes = 9000
    expect(await fetchInstalled()).toHaveLength(2)
  })

  it('says in the log why there is no list', async () => {
    const why = async () => {
      vi.mocked(console.warn).mockClear()
      expect(await fetchInstalled()).toBeNull()
      return String(vi.mocked(console.warn).mock.calls[0]?.[1])
    }
    status = 503
    expect(await why()).toContain('503')
    reply = undefined
    expect(await why()).toContain('connection refused')
  })

  it('lists the others when one entry makes no sense', async () => {
    const { games } = reply as { games: unknown[] }
    for (const odd of [null, 7, {}, { title_id: 5, title_name: 'Odd' }]) {
      reply = { status: 0, games: [odd, ...games] }
      expect(await fetchInstalled()).toHaveLength(2)
      expect(console.warn).toHaveBeenLastCalledWith(expect.stringContaining('1 of 5'))
    }
    // That is no console without games.
    reply = { status: 0, games: [{}] }
    expect(await fetchInstalled()).toBeNull()
  })

  it('keeps the games from last time while the console finds none', async () => {
    const games = await fetchInstalled()
    reply = { status: 0, games: [] }
    expect(await fetchInstalled()).toEqual([])
    expect(await savedInstalled()).toEqual(games)
  })

  it('keeps the icon of a game, also while the drive that the game is on is away', async () => {
    const file = 'data://icons/PPSA01234.png'
    await fetchInstalled()
    expect(await fetchIcons({ data: { titleIds: ['PPSA01234'] } })).toEqual({ PPSA01234: file })
    expect((await savedInstalled())[0]).toMatchObject({ titleId: 'PPSA01234', icon: file })
    expect((await fetchInstalled())?.[0], 'with the next list too').toMatchObject({ icon: file })

    const all = reply
    reply = { status: 0, games: (reply as { games: unknown[] }).games.slice(1) }
    expect(await fetchInstalled()).toHaveLength(1)
    reply = all
    expect((await fetchInstalled())?.[0]).toMatchObject({ icon: file })
  })

  it('keeps the background of a game for as long as its file is there', async () => {
    const scene = 'data://scenes/PPSA01234.jpg'
    files.set(scene, new Uint8Array(9))
    expect((await fetchInstalled())?.[0]).toMatchObject({ titleId: 'PPSA01234', scene })
    expect((await savedInstalled())[0]).toMatchObject({ scene })
    files.delete(scene)
    expect((await fetchInstalled())?.some((g) => g.scene)).toBe(false)
  })

  it('asks anew for an icon that is gone or was cut short', async () => {
    await fetchInstalled()
    await fetchIcons({ data: { titleIds: ['PPSA01234'] } })
    files.set('data://icons/PPSA01234.png', new Uint8Array())
    expect((await fetchInstalled())?.some((g) => g.icon)).toBe(false)
  })

  it('gets as many icons as it can in a moment, and saves them at once', async () => {
    await fetchInstalled()
    let now = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 200))
    const ids = ['PPSA01234', 'CUSA00001', 'PPSA00003', 'PPSA00004', 'PPSA00005', 'PPSA00006']
    const got = await fetchIcons({ data: { titleIds: ids } })
    vi.restoreAllMocks()
    expect(Object.keys(got)).toEqual(ids.slice(0, asked.length))
    expect(asked.length).toBeLessThan(ids.length)
    expect((await savedInstalled()).filter((g) => g.icon)).toHaveLength(2)
  })

  it('says so when the console gives no icons', async () => {
    reply = undefined
    await expect(fetchIcons({ data: { titleIds: ['PPSA01234'] } })).rejects.toThrow()
  })

  it('takes no icon that cannot be shown', async () => {
    await fetchInstalled()
    for (const bad of [undefined, png(9000), new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) {
      icon = bad
      expect(await fetchIcons({ data: { titleIds: ['PPSA01234'] } })).toEqual({ PPSA01234: null })
    }
    expect(asked).toHaveLength(3)
    const odd = '../../config'
    expect(await fetchIcons({ data: { titleIds: [odd] } })).toEqual({ [odd]: null })
    expect(asked, 'nothing else is asked for').toHaveLength(3)
    expect((await savedInstalled()).some((g) => g.icon)).toBe(false)
  })

  it('forgets the addresses that an older version kept', async () => {
    files.set(
      'data://installed.json',
      '[{"titleId":"PPSA01234","name":"Astro","system":"ps5","icon":"http://127.0.0.1:10101/x"}]',
    )
    expect(await savedInstalled()).toEqual([{ titleId: 'PPSA01234', name: 'Astro', system: 'ps5' }])
  })

  describe('where Kraken Mount answers in front of ShadowMountPlus', () => {
    const names = (games: { name: string }[] | null) => games?.map((g) => g.name)
    beforeEach(() => {
      own = '192.168.0.5'
      front = { count: 0, games: [], status: 0 }
    })

    it('lists the games of both, each once', async () => {
      expect(names(await fetchInstalled())).toEqual(['Astro', 'CUSA00001'])
      front = {
        status: 0,
        games: [
          { title_id: 'PPSA07777', name: 'From Kraken', installed: true },
          { title_id: 'PPSA01234', name: 'Astro again', installed: true },
          { title_id: 'PPSA08888', name: 'Not yet', installed: false },
        ],
      }
      const games = await fetchInstalled()
      expect(names(games)).toEqual(['Astro', 'CUSA00001', 'From Kraken'])
      expect(games?.[2]?.system).toBe('ps5')
      expect(await savedInstalled()).toEqual(games)
    })

    it('gets the icons from the one that has them', async () => {
      await fetchInstalled()
      const got = await fetchIcons({ data: { titleIds: ['PPSA01234'] } })
      expect(got).toEqual({ PPSA01234: 'data://icons/PPSA01234.png' })
      expect(asked[0]).toContain('http://192.168.0.5:10101/')
    })

    it('goes by the one that is there', async () => {
      front = new Error('sceHttpSendRequest failed: 0x8041013d')
      expect(await fetchInstalled()).toHaveLength(2)
      front = reply
      reply = undefined
      expect(await fetchInstalled()).toHaveLength(2)
      expect(console.warn).not.toHaveBeenCalled()
    })

    it('does not take an empty list for the answer while the other one is silent', async () => {
      const games = await fetchInstalled()
      takes = 60_000
      expect(await fetchInstalled()).toBeNull()
      expect(String(vi.mocked(console.warn).mock.calls[0]?.[1])).toContain('timed out')
      expect(await savedInstalled()).toEqual(games)
    })

    it('forgets no game of the one that is silent', async () => {
      await fetchInstalled()
      takes = 60_000
      front = { status: 0, games: [{ title_id: 'PPSA07777', name: 'From Kraken' }] }
      expect(names(await fetchInstalled())).toEqual(['From Kraken', 'Astro', 'CUSA00001'])
    })

    it('says in the log when both know of none', async () => {
      reply = front
      expect(await fetchInstalled()).toEqual([])
      expect(console.warn).toHaveBeenCalledWith('console: the list of games is empty')
    })

    it('still says so when an icon cannot be kept', async () => {
      await fetchInstalled()
      full = true
      await expect(fetchIcons({ data: { titleIds: ['PPSA01234'] } })).rejects.toThrow('disk full')
    })
  })

  it('still lists the games when the list cannot be kept', async () => {
    full = true
    expect(await fetchInstalled()).toHaveLength(2)
  })
})
