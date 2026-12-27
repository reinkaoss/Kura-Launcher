import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string>()
let reply: unknown
let full = false

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string }) => {
      if (full) throw new Error('disk full')
      files.set(path, data)
    },
  },
  http: {
    request: async () => {
      if (reply === undefined) throw new Error('connection refused')
      return { status: 200, body: new TextEncoder().encode(JSON.stringify(reply)) }
    },
  },
  system: { info: async () => ({ platform: 'ps5', titleId: 'PPSA91671' }) },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ handler: (run: unknown) => run }),
}))

const { fetchInstalled, savedInstalled } = await import('./console')

describe('installed games', () => {
  beforeEach(() => {
    files.clear()
    full = false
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

  it('keeps the games from last time while the console finds none', async () => {
    const games = await fetchInstalled()
    reply = { status: 0, games: [] }
    expect(await fetchInstalled()).toEqual(games)
    expect(await savedInstalled()).toEqual(games)

    files.clear()
    expect(await fetchInstalled()).toEqual([])
  })

  it('still lists the games when the list cannot be kept', async () => {
    full = true
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await fetchInstalled()).toHaveLength(2)
  })
})
