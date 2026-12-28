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
  fetchIcons:
    vi.fn<(ask: { data: { titleIds: string[] } }) => Promise<Record<string, string | null>>>(),
  fetchScan: vi.fn<(ask: { data: { title: string } }) => Promise<string | null>>(),
  fetchHero: vi.fn(),
  fetchScene: vi.fn<(ask: { data: { titleId: string } }) => Promise<string | null>>(),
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
vi.mock('@/server/scenes', () => server)
vi.mock('@/server/facts', () => server)
vi.mock('@/server/logos', () => server)
vi.mock('@/server/settings', () => server)
vi.mock('@/server/start', () => ({
  beginStart: async () => ({ crashed: false }),
  endStart: async () => {},
}))
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('./collection', () => ({ LISTED: [], findArt: () => undefined }))

const NOTHING = { file: null, logo: null, keyed: false, sources: 99 }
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
let useScenes: typeof import('./library').useScenes
let useSafeStart: typeof import('./safe-start').useSafeStart
let focused = 0
let last: ReturnType<typeof useLibrary>

function Screen() {
  last = useLibrary()
  // As the shelf does with 3D switched off.
  useSafeStart(null, () => {})
  const near = [...last.games.slice(focused), ...last.games.slice(0, focused)]
  useScenes(near)
  useHeroes(near, '')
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
  return client
}
const closes: (() => void)[] = []
const wait = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms))
const titles = () => last.games.map((g) => g.title)

describe('useLibrary', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    ;({ useLibrary, useHeroes, useScenes } = await import('./library'))
    ;({ useSafeStart } = await import('./safe-start'))
    focused = 0
    server.fetchHero.mockImplementation(async () => NOTHING)
    server.readShelf.mockImplementation(async () => shelfWith())
    server.fetchInstalled.mockImplementation(async () => [astro, zelda])
    server.fetchScan.mockImplementation(async () => null)
    server.fetchIcons.mockImplementation(async () => ({}))
    server.fetchScene.mockImplementation(async () => null)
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

  it('asks again while the console does not answer, and stops once it has', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ installed: [] }))
    server.fetchInstalled.mockImplementation(async () => null)
    open()
    await wait()
    expect([last.from, last.ready, last.asking]).toEqual(['nowhere', true, false])
    await wait(5000)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(2)

    let answer = (_: Installed[]) => {}
    server.fetchInstalled.mockImplementation(() => new Promise((done) => (answer = done)))
    await wait(10_000)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(3)
    expect(last.asking, 'nobody has to see that').toBe(false)
    answer([astro, zelda])
    await wait()
    expect([last.from, titles()]).toEqual(['console', ['Astro', 'Zelda']])
    await wait(600_000)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(3)
  })

  it('does not ask for ever, but always when told to', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ installed: [] }))
    server.fetchInstalled.mockImplementation(async () => null)
    open()
    await wait(3_600_000)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(9)

    let answer = (_: null) => {}
    server.fetchInstalled.mockImplementation(() => new Promise((done) => (answer = done)))
    act(() => last.askAgain())
    await wait()
    expect([server.fetchInstalled.mock.calls.length, last.asking]).toEqual([10, true])
    answer(null)
    await wait()
    expect([last.from, last.asking]).toEqual(['nowhere', false])
    await wait(5000)
    expect(server.fetchInstalled, 'and patiently again').toHaveBeenCalledTimes(11)
  })

  it('goes on asking when the console names no games, as it may still look for them', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ installed: [] }))
    server.fetchInstalled.mockImplementation(async () => [])
    open()
    await wait()
    expect([last.from, titles()]).toEqual(['none', []])
    server.fetchInstalled.mockImplementation(async () => [astro])
    await wait(5000)
    expect([last.from, titles()]).toEqual(['console', ['Astro']])
  })

  it('keeps the games from last time while the console names none', async () => {
    server.fetchInstalled.mockImplementation(async () => [])
    open()
    await wait()
    expect([last.from, titles()]).toEqual(['none', ['Astro']])
  })

  it('shows an ask that is under way instead of a second one behind it', async () => {
    server.fetchInstalled.mockImplementation(async () => null)
    open()
    await wait()
    let answer = (_: null) => {}
    server.fetchInstalled.mockImplementation(() => new Promise((done) => (answer = done)))
    await wait(5000)
    expect(last.asking).toBe(false)
    act(() => last.askAgain())
    await wait()
    expect([last.asking, server.fetchInstalled.mock.calls.length]).toEqual([true, 2])
    answer(null)
    await wait()
    expect(last.asking).toBe(false)
    server.fetchInstalled.mockImplementation(never)
    await wait(10_000)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(3)
    expect(last.asking, 'the next is unseen again').toBe(false)
  })

  it('never asks again beside a look-up, nor while the app is about to close', async () => {
    let found = (_: string | null) => {}
    server.readShelf.mockImplementation(async () => shelfWith({ found: {} }))
    server.fetchScan.mockImplementation(() => new Promise((done) => (found = done)))
    server.fetchInstalled.mockImplementation(async () => null)
    const { freeLookUps, holdLookUps } = await import('./look-ups')
    const client = open()
    await wait(6000)
    expect(server.fetchScan).toHaveBeenCalledTimes(1)
    expect(server.fetchInstalled).toHaveBeenCalledTimes(1)
    holdLookUps(client)
    found(null)
    await wait()
    expect(server.fetchInstalled).toHaveBeenCalledTimes(1)
    freeLookUps(client)
    await wait()
    expect(server.fetchInstalled).toHaveBeenCalledTimes(2)
  })

  it('gets the icons of games without a cover, some at a time and each once', async () => {
    const more = ['A', 'B', 'C', 'D'].map(
      (name, i): Installed => ({ titleId: `PPSA1000${i}`, name, system: 'ps5' }),
    )
    server.readShelf.mockImplementation(async () =>
      shelfWith({ settings: { ...defaultSettings, onlineArt: false } }),
    )
    server.fetchInstalled.mockImplementation(async () => [astro, ...more])
    const answers: ((icons: Record<string, string | null>) => void)[] = []
    server.fetchIcons.mockImplementation(() => new Promise((done) => answers.push(done)))
    open()
    await wait(20_000)
    expect(answers).toHaveLength(1)
    answers[0]?.({ PPSA10000: 'data://icons/PPSA10000.png', PPSA10001: null })
    await wait()
    expect(last.games.find((g) => g.title === 'A')?.cover).toBe('data://icons/PPSA10000.png')
    answers[1]?.({ PPSA10002: null, PPSA10003: null })
    await wait(20_000)
    // Astro has a cover, and the others were asked for.
    expect(server.fetchIcons.mock.calls.map(([{ data }]) => data.titleIds)).toEqual([
      ['PPSA10000', 'PPSA10001', 'PPSA10002', 'PPSA10003'],
      ['PPSA10002', 'PPSA10003'],
    ])
  })

  it('leaves the console alone when it does not give icons', async () => {
    const more = Array.from(
      { length: 9 },
      (_, i): Installed => ({ titleId: `PPSA1000${i}`, name: `Game ${i}`, system: 'ps5' }),
    )
    server.fetchInstalled.mockImplementation(async () => more)
    server.fetchIcons.mockImplementation(() => Promise.reject(new Error('timed out')))
    open()
    await wait(20_000)
    expect(server.fetchIcons).toHaveBeenCalledTimes(3)
  })

  it("gets the console's own backgrounds, the game in focus first and each once", async () => {
    const offline = { ...defaultSettings, onlineArt: false }
    const heroes = { 'ps5-astro': { ...NOTHING, file: 'data://steam.jpg' } }
    server.readShelf.mockImplementation(async () => shelfWith({ settings: offline, heroes }))
    server.fetchScene.mockImplementation(async ({ data }) =>
      data.titleId === astro.titleId ? 'data://scenes/astro.jpg' : null,
    )
    focused = 1
    open()
    await wait(20_000)
    expect(server.fetchScene.mock.calls.map(([{ data }]) => data.titleId)).toEqual([
      zelda.titleId,
      astro.titleId,
    ])
    expect(last.games.map((g) => g.hero)).toEqual(['data://scenes/astro.jpg', undefined])
    expect(server.fetchHero, 'nothing is looked up online').not.toHaveBeenCalled()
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

  it('opens without 3D or sounds when the saved settings cannot be read in time', async () => {
    let answer = (_: Shelf) => {}
    server.readShelf.mockImplementation(() => new Promise((done) => (answer = done)))
    open()
    await wait(3010)
    expect(last.ready).toBe(true)
    expect(last.settings).toMatchObject({ cases3d: false, effects: false, music: false })

    answer(shelfWith())
    await wait()
    expect(last.settings).toMatchObject({ cases3d: true, effects: true, music: true })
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

  it('writes what is newest when settings are changed one right after the other', async () => {
    server.readShelf.mockImplementation(async () => shelfWith({ settings: defaultSettings }))
    const written: (() => void)[] = []
    server.writeSettings.mockImplementation(() => new Promise((done) => written.push(done)))
    open()
    await wait()
    act(() => {
      void last.update({ onlineArt: true })
      void last.update({ reducedMotion: true })
      void last.update({ onlineArt: false })
      void last.update({ onlineArt: true })
    })
    const saved = [true, true, false, true]
    for (const [i, onlineArt] of saved.entries()) {
      await wait()
      expect(server.writeSettings).toHaveBeenCalledTimes(i + 1)
      expect(server.writeSettings.mock.lastCall?.[0].data).toMatchObject({ onlineArt })
      written[i]?.()
    }
    await wait()
    expect(last.settings).toMatchObject({ onlineArt: true, reducedMotion: true })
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
