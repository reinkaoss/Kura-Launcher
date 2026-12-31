// The switch together with the real `useSettings`: what is saved, what the app holds, and what is in the file.
import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Shelf } from '@/server/shelf'
import { defaultSettings, type Settings } from './settings'

/** What is in settings.json on the console. */
let file: Settings
/** The storage refuses to write. */
let full = false
const server = {
  readShelf: vi.fn<() => Promise<Shelf>>(),
  fetchInstalled: vi.fn(async () => []),
  fetchIcons: vi.fn(async () => ({})),
  fetchScan: vi.fn(async () => null),
  fetchHero: vi.fn(),
  fetchScene: vi.fn(async () => null),
  fetchLogo: vi.fn(async () => ({ file: null })),
  fetchFacts: vi.fn(async () => ({ system: null, about: null, story: null })),
  writeSettings: vi.fn(async ({ data }: { data: Settings }) => {
    if (full) throw new Error('ENOSPC')
    file = data
  }),
  writeEdits: vi.fn(async () => {}),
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

let runs: 'off' | 'on' | 'stay' = 'off'
const home = {
  state: vi.fn(async () => ({ mode: runs })),
  renew: vi.fn(async (_: { ownTitleId: string }) => ({ renewed: false })),
  set: vi.fn(async ({ mode }: { mode: 'off' | 'stay'; ownTitleId: string }) => {
    runs = mode
    return { mode }
  }),
}
vi.mock('@prosperokit/native/client', () => ({
  custom: { home },
  pad: { state: async () => ({ buttons: 0, connected: true, intercepted: false }) },
}))

let hooks: typeof import('./home')
let lib: typeof import('./library')
let page: ReturnType<typeof hooks.useHome>
let kept: ReturnType<typeof lib.useSettings>
let close = () => {}

function Page() {
  const [, draw] = useState(0)
  void draw
  page = hooks.useHome()
  kept = lib.useSettings()
  return null
}
function Shelf_() {
  hooks.useNewestHome(true)
  kept = lib.useSettings()
  return null
}

/** Starts the app anew and opens one page of it. */
async function open(what: 'page' | 'shelf') {
  vi.resetModules()
  hooks = await import('./home')
  lib = await import('./library')
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform: 'ps5', titleId: 'X', version: '1', uptimeMs: 0 }
  const client = new QueryClient({
    defaultOptions: {
      queries: { networkMode: 'always', retry: false, staleTime: Number.POSITIVE_INFINITY },
      mutations: { networkMode: 'always' },
    },
  })
  close = renderNative(
    createElement(QueryClientProvider, { client }, createElement(what === 'page' ? Page : Shelf_)),
    { bridge },
  ).unmount
}
const wait = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms))
const sent = () => home.set.mock.calls.map(([asked]) => asked)
const said = () => toast.mock.calls.map(([t]) => (typeof t === 'string' ? t : t.title))

describe('off that could not be saved', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    full = false
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    server.readShelf.mockImplementation(async () => ({
      settings: file,
      edits: {},
      installed: [],
      found: {},
      outdated: [],
      heroes: {},
      facts: {},
      logos: {},
      oldLogos: [],
    }))
  })
  afterEach(() => {
    close()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('switches nothing, however often it is pressed, and stays off once it could be saved', async () => {
    file = { ...defaultSettings, homeMode: 'stay' }
    runs = 'stay'
    full = true
    await open('page')
    await wait()
    expect([page.on, page.busy]).toEqual([true, false])

    for (const press of ['first', 'second']) {
      await act(() => page.flip())
      await wait()
      expect(sent(), `${press} press: nothing switched`).toEqual([])
      expect(page.on).toBe(true)
      // What the app holds is what is in the file.
      expect([kept.settings.homeMode, file.homeMode], press).toEqual(['stay', 'stay'])
    }
    expect(new Set(said())).toEqual(new Set(['Your change was not saved']))

    // The storage works again: off is saved, and only then is the program told.
    full = false
    server.writeSettings.mockClear()
    await act(() => page.flip())
    await wait()
    expect(server.writeSettings.mock.calls.at(0)?.[0].data.homeMode).toBe('off')
    expect(sent()).toEqual([{ mode: 'off', ownTitleId: 'X' }])
    expect([page.on, file.homeMode]).toEqual([false, 'off'])
    close()

    // The console is restarted, and the app opened.
    home.set.mockClear()
    runs = 'off'
    await open('shelf')
    await wait(60_000)
    expect(sent(), 'nothing is sent by itself after it was switched off').toEqual([])
  })

  it('does not get written by the next save of something else', async () => {
    file = { ...defaultSettings, homeMode: 'stay' }
    runs = 'stay'
    full = true
    await open('page')
    await wait()
    await act(() => page.flip())
    await wait()
    expect(sent()).toEqual([])

    // The storage is fine again, and another setting is changed.
    full = false
    await act(() => kept.update({ reducedMotion: true }))
    await wait()
    expect(file.reducedMotion).toBe(true)
    expect([runs, page.on, file.homeMode]).toEqual(['stay', true, 'stay'])
  })
})
