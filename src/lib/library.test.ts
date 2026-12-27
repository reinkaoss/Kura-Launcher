import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Shelf } from '@/server/shelf'
import { Busy } from './busy'
import type { Edits, Installed } from './games'
import { defaultSettings, type Settings } from './settings'

const server = {
  readShelf: vi.fn<() => Promise<Shelf>>(),
  fetchInstalled: vi.fn<() => Promise<Installed[] | null>>(),
  fetchScan: vi.fn<(ask: { data: { title: string } }) => Promise<string | null>>(),
  fetchHero: vi.fn(),
  fetchLogo:
    vi.fn<
      (ask: { data: { system: string } }) => Promise<{ file: string | null; later?: boolean }>
    >(),
  fetchFacts: vi.fn(async () => ({ system: null, about: null, story: null })),
  writeSettings: vi.fn<(ask: { data: Settings }) => Promise<void>>(),
  writeEdits: vi.fn<(ask: { data: Edits }) => Promise<void>>(),
}
const toast = vi.fn()
vi.mock('@/server/shelf', () => server)
vi.mock('@/server/console', () => server)
vi.mock('@/server/covers', () => server)
vi.mock('@/server/facts', () => server)
vi.mock('@/server/logos', () => server)
vi.mock('@/server/settings', () => server)
vi.mock('@/server/start', () => ({
  beginStart: async () => ({ crashed: false }),
  endStart: async () => {},
}))
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('./collection', () => ({ LISTED: [], findArt: () => undefined }))

const never = () => new Promise<never>(() => {})
const astro: Installed = { titleId: 'PPSA00001', name: 'Astro', system: 'ps5' }
const zelda: Installed = { titleId: 'PPSA00002', name: 'Zelda', system: 'ps5' }
const shelfWith = (more: Partial<Shelf> = {}): Shelf => ({
  settings: { ...defaultSettings, onlineArt: true },
  edits: {},
  installed: [astro],
  found: { 'ps5-astro': 'data://astro.jpg', 'ps5-zelda': null },
  outdated: [],
  heroes: {},
  facts: {},
  logos: { ps5: 'data://logos/ps5.png' },
  oldLogos: [],
  ...more,
})

let useLibrary: typeof import('./library').useLibrary
let useHeroes: typeof import('./library').useHeroes
let focused = 0
let last: ReturnType<typeof useLibrary>

function Screen() {
  last = useLibrary()
  useHeroes([...last.games.slice(focused), ...last.games.slice(0, focused)], '')
  return null
}

function open() {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform: 'ps5', titleId: 'X', version: '1', uptimeMs: 0 }
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  })
  // Two at once, as the shelf and its panel do.
  const view = renderNative(
    createElement(QueryClientProvider, { client }, createElement(Screen), createElement(Screen)),
    { bridge },
  )
  closes.push(view.unmount)
}
const closes: (() => void)[] = []
const wait = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms))
const titles = () => last.games.map((g) => g.title)

describe('useLibrary', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    ;({ useLibrary, useHeroes } = await import('./library'))
    focused = 0
    server.fetchHero.mockImplementation(never)
    server.readShelf.mockImplementation(async () => shelfWith())
    server.fetchInstalled.mockImplementation(async () => [astro, zelda])
    server.fetchScan.mockImplementation(async () => null)
    server.writeSettings.mockImplementation(async () => {})
    server.writeEdits.mockImplementation(async () => {})
  })
  afterEach(() => {
    for (const close of closes.splice(0)) close()
    vi.useRealTimers()
  })

  it('opens with the games from last time while the console is still asked', async () => {
    let answer = (_: Installed[]) => {}
    server.fetchInstalled.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait()
    expect(last.ready).toBe(true)
    expect(titles()).toEqual(['Astro'])

    answer([astro, zelda])
    await wait()
    expect(titles()).toEqual(['Astro', 'Zelda'])
    expect(last.from).toBe('console')
    expect(server.fetchInstalled).toHaveBeenCalledOnce()
  })

  it('keeps the games from last time when the console does not answer', async () => {
    server.fetchInstalled.mockImplementation(async () => null)
    open()
    await wait()
    expect(titles()).toEqual(['Astro'])
    expect(last.from).toBe('saved')
  })

  it('waits for the console when nothing is saved, but not for long', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ installed: [] }))
    server.fetchInstalled.mockImplementation(never)
    open()
    await wait()
    expect(last.ready).toBe(false)
    await wait(3000)
    expect(last.ready).toBe(true)
  })

  it('opens without 3D when the saved settings cannot be read in time', async () => {
    let answer = (_: Shelf) => {}
    server.readShelf.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait(3010)
    expect(last.ready).toBe(true)
    expect(last.settings.cases3d).toBe(false)

    answer(shelfWith())
    await wait()
    expect(last.settings.cases3d).toBe(true)
  })

  it('never saves over what it has not read yet', async () => {
    let answer = (_: Shelf) => {}
    server.readShelf.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait(3010)
    const game = { id: 'PPSA00001', detected: { title: 'Astro', system: 'ps5' } } as never
    void last.update({ reducedMotion: true })
    last.edit(game, { system: 'n64' })
    last.edit(game, { hidden: true })
    await wait()
    expect(server.writeSettings).not.toHaveBeenCalled()
    expect(server.writeEdits).not.toHaveBeenCalled()

    const settings = { ...defaultSettings, steamGridDbKey: 'mine' }
    answer(shelfWith({ settings, edits: { PPSA00002: { hidden: true } } }))
    await wait()
    expect(server.writeSettings).toHaveBeenLastCalledWith({
      data: { ...settings, reducedMotion: true },
    })
    expect(server.writeEdits).toHaveBeenLastCalledWith({
      data: { PPSA00001: { system: 'n64', hidden: true }, PPSA00002: { hidden: true } },
    })
  })

  it('says so when a change cannot be saved', async () => {
    server.readShelf.mockImplementation(async () => {
      throw new Error('no answer')
    })
    open()
    await wait()
    expect(last.ready).toBe(true)
    await act(async () => last.update({ reducedMotion: true }))
    expect(server.writeSettings).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Your change was not saved' }),
    )
  })

  it('swaps a saved cover for a box scan, and shows it until the scan is there', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ outdated: ['ps5-astro'] }))
    let answer = (_: string) => {}
    server.fetchScan.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait()
    expect(server.fetchScan).toHaveBeenCalledWith({ data: { system: 'ps5', title: 'Astro' } })
    expect(last.games[0]?.cover).toBe('data://astro.jpg')

    answer('data://astro-box.jpg')
    await wait()
    expect(last.games[0]?.cover).toBe('data://astro-box.jpg')
    // Both screens want it; it is asked for once.
    expect(server.fetchScan).toHaveBeenCalledTimes(1)
  })

  it('looks nothing up on a console until that is switched on and saved', async () => {
    const settings = { ...defaultSettings }
    server.readShelf.mockImplementation(async () => shelfWith({ settings, found: {} }))
    let written = () => {}
    server.writeSettings.mockImplementation(() => new Promise((done) => (written = done)))
    open()
    await wait(1000)
    expect(server.fetchScan).not.toHaveBeenCalled()
    expect(server.fetchHero).not.toHaveBeenCalled()

    act(() => void last.update({ onlineArt: true }))
    await wait(1000)
    expect(server.fetchScan).not.toHaveBeenCalled()
    written()
    await wait(1000)
    expect(last.settings.onlineArt).toBe(true)
    expect(server.fetchScan).toHaveBeenCalled()
    expect(server.fetchHero).toHaveBeenCalled()
  })

  it('goes on to the next game when one cannot be looked up, and does not try it again', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ found: {} }))
    server.fetchScan.mockImplementation(async ({ data }) => {
      if (data.title === 'Astro') throw new Error('title too odd')
      return 'data://zelda.jpg'
    })
    open()
    await wait()
    await wait()
    expect(server.fetchScan.mock.calls.map(([{ data }]) => data.title)).toEqual(['Astro', 'Zelda'])
    expect(last.games.map((g) => g.cover)).toContain('data://zelda.jpg')
  })

  it('tries a game again later when a site was asked too often, and goes on meanwhile', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ found: {} }))
    let isTooMuch = true
    server.fetchScan.mockImplementation(async ({ data }) => {
      if (data.title === 'Astro' && isTooMuch) throw new Busy('wikipedia')
      return `data://${data.title}.jpg`
    })
    open()
    await wait()
    await wait()
    const asked = () => server.fetchScan.mock.calls.map(([{ data }]) => data.title)
    expect(asked()).toEqual(['Astro', 'Zelda'])
    isTooMuch = false
    await wait(41_000)
    await wait()
    expect(asked()).toEqual(['Astro', 'Zelda', 'Astro'])
    expect(last.games.map((g) => g.cover)).toContain('data://Astro.jpg')
  })

  it('looks for one wide picture at a time: next, the one of the game in focus by then', async () => {
    let answer = (_: unknown) => {}
    server.fetchHero.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait(300)
    expect(server.fetchHero).toHaveBeenCalledTimes(1)
    focused = 1
    await act(async () => last.update({ reducedMotion: true }))
    await wait(1000)
    expect(server.fetchHero).toHaveBeenCalledTimes(1)
    answer({ file: null, logo: null, keyed: false, sources: 99 })
    await wait(300)
    await wait(300)
    const titles = server.fetchHero.mock.calls.map(([ask]) => ask.data.title)
    expect(titles).toEqual(['Astro', 'Zelda'])
  })

  it('fetches the better picture of a console logo once, when the site is not busy', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ oldLogos: ['ps5'] }))
    server.fetchLogo.mockImplementationOnce(async () => ({ file: null, later: true }))
    server.fetchLogo.mockImplementation(async () => ({ file: 'data://logos/ps5.png' }))
    open()
    await wait(300)
    expect(server.fetchLogo.mock.calls).toEqual([[{ data: { system: 'ps5' } }]])
    await wait(31_000)
    expect(server.fetchLogo).toHaveBeenCalledTimes(2)
    await wait(60_000)
    expect(server.fetchLogo).toHaveBeenCalledTimes(2)
  })

  it('looks for the pictures of the games beside the one in focus, after its own', async () => {
    const nothing = { file: null, logo: null, keyed: false, sources: 99 }
    server.fetchHero.mockImplementation(async () => nothing)
    open()
    const asked = () => server.fetchHero.mock.calls.map(([ask]) => ask.data.title)
    await wait(300)
    expect(asked()).toEqual(['Astro'])
    await wait(1600)
    expect(asked()).toEqual(['Astro', 'Zelda'])
    // What nobody has is not asked for again.
    await wait(5000)
    expect(asked()).toHaveLength(2)
  })
})
