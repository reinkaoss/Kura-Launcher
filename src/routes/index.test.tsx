import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { FunctionComponent } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { layoutSchema } from '@/components/shelf/layout'
import { defaultSettings } from '@/lib/settings'

const installed = Array.from({ length: 14 }, (_, i) => ({
  titleId: `PPSA000${10 + i}`,
  name: `Game ${10 + i}`,
  system: 'ps5',
  icon: `data://icons/${i}.png`,
}))
const nothing = async () => null
let cases3d = false
let movingBackgrounds = false
const prepareClip = vi.fn(async () => true)
const step = vi.fn(({ stop }: { stop?: boolean }) =>
  stop ? Promise.resolve(0) : new Promise<number>(() => {}),
)
/** The list from last time, and what the console says now. */
let known = installed
let answer: typeof installed | null = installed
const beginStart = vi.fn(async () => ({ crashed: false }))
const server = {
  readShelf: async () => ({
    settings: { ...defaultSettings, cases3d, movingBackgrounds, artTold: true },
    edits: {},
    installed: known,
    found: {},
    outdated: [],
    heroes: {},
    facts: {},
    logos: {},
    oldLogos: [],
  }),
  fetchInstalled: async () => answer,
  fetchIcons: async () => ({}),
  writeSettings: nothing,
  writeEdits: nothing,
  readStats: async () => ({}),
  fetchPlayed: async () => ({}),
  fetchTrophies: nothing,
  readProfile: nothing,
  fetchProfile: nothing,
  beginStart,
  endStart: nothing,
}
// Look-ups are off, so nothing asks for these.
const none = { fetchScan: nothing, fetchHero: nothing, searchCovers: nothing, saveCover: nothing }
vi.mock('@/server/shelf', () => server)
vi.mock('@/server/console', () => server)
vi.mock('@/server/covers', () => none)
vi.mock('@/server/clips', () => ({ prepareClip, clearClipMarker: nothing }))
vi.mock('@/server/facts', () => ({ fetchFacts: nothing }))
vi.mock('@/server/logos', () => ({ fetchLogo: nothing }))
vi.mock('@/server/stats', () => server)
vi.mock('@/server/profile', () => server)
vi.mock('@/server/start', () => server)

const launch = vi.fn()
const exit = vi.fn()
const cue = vi.fn()
const useMusic = vi.fn()
const toast = vi.fn()
vi.mock('@/components/ui/toast', async (original) => ({ ...(await original<object>()), toast }))
vi.mock('@/lib/sounds', () => ({ cue, useMusic, soundsRead: nothing }))
vi.mock('@prosperokit/native/client', async (original) => ({
  ...(await original<object>()),
  pad: { state: async () => ({ buttons: 0, connected: true }), setLightBar: nothing },
  app: { exit },
  custom: { video: { step }, launcher: { launch }, shelf: { user: async () => ({ id: 1 }) } },
}))
vi.mock('@/lib/collection', () => ({ LISTED: [], findArt: () => undefined }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ navigate: nothing }),
}))
let preferences = layoutSchema.parse({})
vi.mock('@/components/shelf/layout-store', () => ({
  useLayout: () => ({ preferences, save: () => true, ready: true }),
}))

let view: ReturnType<typeof renderNative>
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const at = (id: string) => {
  const node = view.find(id)
  if (!node) throw new Error(`There is no ${id}.`)
  return node
}
const send = (id: string, event: string, payload?: object) =>
  act(async () => view.fireEvent(at(id), event, payload))
const key = (button: string, phase: 'down' | 'up') => send('shelf', 'key', { button, phase })
/** A button that the page listens for wherever the focus is. Every test has its own copy of that. */
const pad = async (button: string) => {
  const { dispatchNativeEvent } = await import('@prosperokit/react/host')
  await act(async () => dispatchNativeEvent(0, 'key', { button, phase: 'down' }))
}
/** Whether the page has moved the focus there. */
const wentTo = (id: string) => view.ops.some((op) => op[0] === 8 && op[1] === at(id).id)

async function open(layout: 'Shelf' | 'Gallery') {
  preferences = layoutSchema.parse({ views: { all: layout } })
  const { Route } = await import('./index')
  const Page = Route.options.component as FunctionComponent
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform: 'ps5', titleId: 'X', version: '1', uptimeMs: 0 }
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } },
  })
  view = renderNative(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
    { bridge },
  )
  await wait(100)
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  launch.mockReset()
  exit.mockReset()
  cue.mockReset()
  useMusic.mockReset()
  toast.mockReset()
  beginStart.mockClear()
  cases3d = false
  movingBackgrounds = false
  step.mockClear()
  prepareClip.mockClear()
  known = answer = installed
})
afterEach(() => {
  view.unmount()
  vi.useRealTimers()
})

it('stays on the last row while Down is held', async () => {
  await open('Gallery')
  // As the engine sends it: at once, after 350 ms, and then every 80 ms.
  await key('down', 'down')
  for (const ms of [350, 80, 80]) {
    await wait(ms)
    await key('down', 'down')
  }
  expect(wentTo('dock-home')).toBe(false)
  await key('down', 'up')
  await wait(50)
  await key('down', 'down')
  expect(wentTo('dock-home'), 'another press').toBe(true)
})

it('goes to the bottom row with a quick second press', async () => {
  await open('Gallery')
  for (const phase of ['down', 'up', 'down'] as const) {
    await key('down', phase)
    await wait(60)
  }
  expect(wentTo('dock-home')).toBe(true)
})

it('shows that Up leads to the buttons, until it has', async () => {
  await open('Shelf')
  expect(at('way-up').children).toHaveLength(1)
  await send('play', 'focus')
  expect(at('way-up').children).toHaveLength(0)
  await send('more', 'focus')
  await send('more', 'press')
  expect(view.find('game-panel')).not.toBeNull()
})

it('works as before after a game that did not start', async () => {
  await open('Shelf')
  launch.mockRejectedValueOnce(new Error('no'))
  await send('shelf', 'press')
  await wait(50)
  expect(launch).toHaveBeenCalledTimes(1)
  exit.mockRejectedValueOnce(new Error('no'))
  await send('dock-power', 'press')
  await wait(50)
  expect(exit).toHaveBeenCalledTimes(1)
  launch.mockResolvedValueOnce({ exit: false })
  await send('shelf', 'press')
  await wait(1000)
  expect(launch).toHaveBeenCalledTimes(2)
})

it('starts the 3D shelf, and its guard, with the first game', async () => {
  cases3d = true
  known = answer = []
  await open('Shelf')
  await wait(4000)
  expect(beginStart).not.toHaveBeenCalled()
  answer = installed
  // It goes no further here: there is no native code to draw them.
  beginStart.mockResolvedValueOnce({ crashed: true })
  await wait(2000)
  expect(beginStart).toHaveBeenCalledTimes(1)
})

it.each([
  ['names none, as it may still look for them', [], 0],
  ['does not answer', null, 1],
])('tells of the list from last time when the console %s', async (_, says, times) => {
  answer = says
  await open('Shelf')
  await wait(1000)
  expect(toast).toHaveBeenCalledTimes(times)
  expect(view.find('play')).not.toBeNull()
})

it('sounds like the console when the shelf moves, and only then', async () => {
  await open('Shelf')
  const heard = async () => {
    await wait(400)
    return cue.mock.calls.splice(0).flat()
  }
  const press = async (button: string) => {
    await key(button, 'down')
    await key(button, 'up')
    return heard()
  }
  expect(await press('left'), 'the first game').toEqual(['edge'])
  expect(await press('right')).toEqual(['move'])
  expect(await press('right')).toEqual(['move'])
  await pad('l1')
  expect(await heard(), 'the first tab').toEqual(['edge'])
  await pad('r1')
  expect(await heard()).toEqual(['tab'])
  await pad('options')
  expect(await heard(), 'there is no game on that tab').toEqual([])
  await pad('l1')
  await heard()
  await pad('options')
  expect(await heard()).toEqual(['menu'])
})

it('has the music of the game in focus, until it is being started', async () => {
  await open('Shelf')
  const music = () => useMusic.mock.lastCall?.[0]
  const first = music()
  expect(first).toMatch(/^PPSA000/)
  await key('right', 'down')
  await key('right', 'up')
  await wait(400)
  expect(music()).toMatch(/^PPSA000/)
  expect(music()).not.toBe(first)
  launch.mockReturnValueOnce(new Promise(() => {}))
  await send('shelf', 'press')
  await wait(50)
  expect(music()).toBeUndefined()
})

it('does not prepare a movie by default', async () => {
  await open('Shelf')
  await wait(2000)
  expect(prepareClip).not.toHaveBeenCalled()
})
it.each(['right', 'options'])('waits for rest then stops an active clip on %s', async (button) => {
  movingBackgrounds = true
  await open('Shelf')
  await wait(1200)
  expect(prepareClip).not.toHaveBeenCalled()
  await wait(400)
  expect(step).toHaveBeenCalledTimes(1)
  if (button === 'options') await pad(button)
  else await key(button, 'down')
  await wait(20)
  expect(step).toHaveBeenLastCalledWith(expect.objectContaining({ stop: true }))
  if (button === 'options') expect(view.find('game-panel')).not.toBeNull()
})
