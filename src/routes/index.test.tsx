import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { FunctionComponent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
let launching = true
/** How “Use as home screen” was left. */
let homeMode: 'off' | 'stay' | undefined
/** What was said about looking for covers. */
let art = { artTold: true, onlineArt: false }
/** The list from last time, and what the console says now. */
let known = installed
let answer: typeof installed | null = installed
const writeSettings = vi.fn(async (_: { data: { place?: object; homeMode?: string } }) => {})
const beginStart = vi.fn(async () => ({ crashed: false }))
const server = {
  readShelf: async () => ({
    settings: { ...defaultSettings, cases3d, launching, homeMode, ...art },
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
  writeSettings,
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
vi.mock('@/server/settings', () => server)
vi.mock('@/server/console', () => server)
vi.mock('@/server/covers', () => none)
vi.mock('@/server/facts', () => ({ fetchFacts: nothing }))
vi.mock('@/server/logos', () => ({ fetchLogo: nothing }))
vi.mock('@/server/stats', () => server)
vi.mock('@/server/profile', () => server)
vi.mock('@/server/start', () => server)

const launch = vi.fn()
const renew = vi.fn(async () => ({ renewed: true }))
/** What the program for the home screen does on the console. */
let runs = 'off'
const state = vi.fn(async () => ({ mode: runs }))
const set = vi.fn(async ({ mode }: { mode: string; ownTitleId: string }) => ({ mode }))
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
  custom: {
    launcher: { launch },
    shelf: { user: async () => ({ id: 1 }) },
    home: { renew, state, set },
  },
}))
vi.mock('@/lib/collection', () => ({ LISTED: [], findArt: () => undefined }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ navigate: nothing }),
}))
let preferences = layoutSchema.parse({})
const save = vi.fn((_: typeof preferences) => true)
vi.mock('@/components/shelf/layout-store', () => ({
  useLayout: () => ({ preferences, save, ready: true }),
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
const pad = async (button: string, phase: 'down' | 'up' = 'down') => {
  const { dispatchNativeEvent } = await import('@prosperokit/react/host')
  await act(async () => dispatchNativeEvent(0, 'key', { button, phase }))
}
/** Whether the page has moved the focus there. */
const wentTo = (id: string) => view.ops.some((op) => op[0] === 8 && op[1] === at(id).id)

async function open(
  layout: 'Showcase' | 'Bookshelf' | 'Disc' | 'Gallery' | 'Orbit',
  others: object = {},
) {
  preferences = layoutSchema.parse({ views: { all: layout }, ...others })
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
  renew.mockClear()
  state.mockReset()
  set.mockReset()
  runs = 'off'
  homeMode = undefined
  exit.mockReset()
  cue.mockReset()
  useMusic.mockReset()
  toast.mockReset()
  save.mockClear()
  beginStart.mockClear()
  writeSettings.mockClear()
  cases3d = false
  launching = true
  art = { artTold: true, onlineArt: false }
  known = answer = installed
})
afterEach(() => {
  view.unmount()
  vi.useRealTimers()
})

it('has an older helper replaced once, a few seconds after the start', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {})
  await open('Showcase')
  await wait(2000)
  expect(renew, 'the shelf comes first').not.toHaveBeenCalled()
  await wait(5000)
  expect(renew.mock.calls).toEqual([[{ ownTitleId: 'X' }]])
  expect(log).toHaveBeenCalledWith('home: an older program was replaced')
  await wait(60_000)
  expect(renew).toHaveBeenCalledTimes(1)
  expect(toast).not.toHaveBeenCalled()
  // Nobody has switched it on, so none is sent and nothing is saved.
  expect(set).not.toHaveBeenCalled()
  expect(writeSettings).not.toHaveBeenCalled()
})

it('has the helper started again when it was left on and the console was restarted', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  homeMode = 'stay'
  await open('Showcase')
  await wait(2000)
  expect(set, 'the shelf comes first').not.toHaveBeenCalled()
  await wait(5000)
  expect(set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
  await wait(60_000)
  expect(set).toHaveBeenCalledTimes(1)
  expect(toast).not.toHaveBeenCalled()
  expect(writeSettings).not.toHaveBeenCalled()
})

it('saves that the helper is on when one runs that was never saved', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  runs = 'stay'
  await open('Showcase')
  await wait(5000)
  expect(writeSettings.mock.calls.map(([{ data }]) => data.homeMode)).toEqual(['stay'])
  expect(set).not.toHaveBeenCalled()
})

it('sends no helper by itself while games are not started from this app', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  homeMode = 'stay'
  launching = false
  await open('Showcase')
  await wait(60_000)
  expect(set).not.toHaveBeenCalled()
  expect(toast.mock.calls.map(([said]) => said.title)).toEqual([
    '“Use as home screen” is not on yet',
  ])
})

it('leaves the helper alone while a game starts', async () => {
  launch.mockReturnValueOnce(new Promise(() => {}))
  await open('Showcase')
  await key('cross', 'down')
  await key('cross', 'up')
  await send('shelf', 'press')
  await wait(10_000)
  expect(launch).toHaveBeenCalledTimes(1)
  expect(renew).not.toHaveBeenCalled()
  expect(set).not.toHaveBeenCalled()
})

it('has the helper there before a game that is started sooner, when it was left on', async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  homeMode = 'stay'
  let started = (_: { mode: string }) => {}
  set.mockReturnValueOnce(
    new Promise((resolve) => {
      started = resolve
    }),
  )
  launch.mockReturnValueOnce(new Promise(() => {}))
  await open('Showcase')
  await key('cross', 'down')
  await key('cross', 'up')
  await send('shelf', 'press')
  await wait(1000)
  // Or the game would run without it, and this app would not come back afterwards.
  expect(set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
  expect(launch, 'both go to the same loader, one after the other').not.toHaveBeenCalled()
  await act(async () => started({ mode: 'stay' }))
  await wait(1000)
  expect(launch).toHaveBeenCalledTimes(1)
  await wait(60_000)
  expect(set).toHaveBeenCalledTimes(1)
  expect(renew).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

it('starts the game all the same when the helper takes too long', async () => {
  homeMode = 'stay'
  set.mockReturnValueOnce(new Promise(() => {}))
  launch.mockReturnValueOnce(new Promise(() => {}))
  await open('Showcase')
  await key('cross', 'down')
  await key('cross', 'up')
  await send('shelf', 'press')
  await wait(4000)
  expect(launch).not.toHaveBeenCalled()
  await wait(2000)
  expect(launch).toHaveBeenCalledTimes(1)
})

it('starts the game all the same when the helper cannot be started, and says so', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  homeMode = 'stay'
  set.mockRejectedValueOnce(Object.assign(new Error('refused'), { code: 'ENOLOADER' }))
  launch.mockReturnValueOnce(new Promise(() => {}))
  await open('Showcase')
  await key('cross', 'down')
  await key('cross', 'up')
  await send('shelf', 'press')
  await wait(1000)
  expect(launch).toHaveBeenCalledTimes(1)
  expect(toast.mock.calls.map(([said]) => [said.title, said.description])).toEqual([
    ['“Use as home screen” is not on yet', 'No payload loader (port 9021) is running.'],
  ])
  expect(writeSettings.mock.calls.every(([{ data }]) => data.homeMode === 'stay')).toBe(true)
  expect(log).toHaveBeenCalledTimes(1)
  log.mockRestore()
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

it('shows each view while it is in focus in the panel, and keeps only what is chosen', async () => {
  await open('Showcase')
  const views = async () => {
    if (!view.find('sort-menu')) await pad('triangle')
    await send('open-view', 'press')
  }
  await views()
  expect(view.find('view-panel')).not.toBeNull()
  await send('view-Bookshelf', 'focus')
  expect(view.find('flat-shelf')).not.toBeNull()
  expect(at('view-Showcase').props.autoFocus, 'the focus is not called back').toBe(true)
  expect(at('view-Bookshelf').props.autoFocus).toBeFalsy()
  await send('view-Gallery', 'focus')
  expect(view.find('flat-shelf')).toBeNull()
  await send('view-panel', 'back')
  expect(view.find('view-panel')).toBeNull()
  expect(at('open-view').text, 'as it was').toContain('Showcase')
  expect(at('open-view').props.autoFocus, 'where it was opened from').toBe(true)
  expect(save).not.toHaveBeenCalled()

  await views()
  await send('view-Bookshelf', 'focus')
  await send('view-Bookshelf', 'press')
  expect(view.find('sort-menu')).toBeNull()
  expect(save.mock.lastCall?.[0].views).toEqual({ all: 'Bookshelf' })
  await views()
  await send('view-Gallery', 'focus')
  await pad('triangle')
  expect(view.find('view-panel')).toBeNull()
  expect(save.mock.lastCall?.[0]).toMatchObject({ views: {}, browseView: 'Gallery' })
})

it('offers the views, and no order, where there is only one game', async () => {
  known = answer = installed.slice(0, 1)
  await open('Showcase')
  await pad('triangle')
  expect(at('open-view').props.autoFocus).toBe(true)
  expect(view.find('sort-Default')).toBeNull()
  expect(view.find('filter-status')).toBeNull()
})

it('goes to the menu and back with the touchpad', async () => {
  await open('Showcase')
  await pad('touchpad')
  expect(wentTo('dock-home')).toBe(true)
  await send('dock-home', 'focus')
  view.ops.length = 0
  await pad('touchpad')
  expect(wentTo('shelf')).toBe(true)
})

it('says which game of how many it is only where many are seen at a time', async () => {
  await open('Gallery')
  expect(at('count').text).toBe('1 of 14')
  view.unmount()
  await open('Showcase')
  expect(view.find('count')).toBeNull()
})

it('has all games in a row below a case with its disc, but for where the menu is', async () => {
  await open('Disc')
  const style = (id: string) => at(id).props.style as { left: number; opacity: number }
  const marked = () => style('row-focus').left
  expect(view.find('flat-disc')).not.toBeNull()
  expect(at('title').text).toBe('Game 10')
  const first = marked()
  await key('right', 'down')
  await key('right', 'up')
  await wait(400)
  expect(at('title').text).toBe('Game 11')
  expect(marked()).toBeGreaterThan(first)
  expect(style('cover-row').opacity).toBe(1)
  await send('shelf', 'back')
  await send('dock-home', 'focus')
  expect(style('cover-row').opacity).toBe(0)
})

it('names the game when the 3D shelf cannot start', async () => {
  cases3d = true
  await open('Bookshelf')
  expect(at('title').text).toBe('Game 10')
  expect(at('facts').text).toContain('PS5')
})

it.each([
  ['options', 'game-panel'],
  ['triangle', 'sort-menu'],
])('opens what belongs to a button beside the cases (%s)', async (button, panel) => {
  await open('Showcase')
  await pad(button)
  expect(view.find(panel)).not.toBeNull()
})

it.each(['square', 'r2', 'down'])('leaves the cases for a page of its own (%s)', async (button) => {
  await open('Showcase')
  expect(view.find('actions')).not.toBeNull()
  if (button === 'down') await key('down', 'down')
  else await pad(button)
  expect(view.find('actions')).toBeNull()
})

it('has everything that has no button of its own in the menu', async () => {
  await open('Showcase')
  await send('shelf', 'back')
  expect(wentTo('dock-home')).toBe(true)
  for (const name of ['recent', 'search', 'messages', 'cinema', 'tabs', 'online'])
    expect(view.find(`dock-${name}`), name).not.toBeNull()
  for (const name of ['settings', 'profile', 'power'])
    expect(view.find(`dock-${name}`), name).not.toBeNull()
})

describe('looking for covers', () => {
  const asked = () => view.find('ask-covers') !== null
  const saved = () => writeSettings.mock.lastCall?.[0].data
  beforeEach(() => {
    art = { artTold: false, onlineArt: false }
  })

  it.each([
    ['ask-covers-yes', 'press', true],
    ['ask-covers-no', 'press', false],
    ['ask-covers', 'back', false],
  ])('is asked once, and does as it is told (%s, %s)', async (id, event, onlineArt) => {
    await open('Showcase')
    expect(asked()).toBe(true)
    expect(writeSettings, 'nothing before the answer').not.toHaveBeenCalled()
    await wait(1000)
    await send(id, event)
    await wait(100)
    expect(asked()).toBe(false)
    expect(saved()).toMatchObject({ artTold: true, onlineArt })
    expect(toast).toHaveBeenCalledTimes(onlineArt ? 1 : 0)
    await wait(5000)
    expect(asked(), 'never again').toBe(false)
    expect(at('title').text).toBe('Game 10')
  })

  it('does not take a press that was meant for the game as an answer', async () => {
    await open('Showcase')
    await send('ask-covers-yes', 'press')
    await send('ask-covers', 'back')
    expect(asked()).toBe(true)
    expect(writeSettings).not.toHaveBeenCalled()
  })

  it.each([
    { artTold: true, onlineArt: false },
    { artTold: false, onlineArt: true },
  ])('is not asked when that is settled (%o)', async (settled) => {
    art = settled
    await open('Showcase')
    await wait(1000)
    expect(asked()).toBe(false)
  })

  it('waits for a list of games', async () => {
    known = answer = []
    await open('Showcase')
    expect(asked()).toBe(false)
    answer = installed
    await wait(6000)
    expect(asked()).toBe(true)
  })
})

it('says that a game is not installed only when it is not', async () => {
  launching = false
  await open('Showcase')
  expect(at('actions').text).not.toContain('Not installed')
  expect(view.find('play')).toBeNull()
})

it('sends nothing for a press while games are not started from this app', async () => {
  launching = false
  // The switch was left on: the press does not start its program either.
  homeMode = 'stay'
  await open('Showcase')
  await send('shelf', 'press')
  await wait(50)
  expect(launch).not.toHaveBeenCalled()
  expect(set).not.toHaveBeenCalled()
  expect(writeSettings).not.toHaveBeenCalled()
  expect(view.find('starting')).toBeNull()
  expect(toast.mock.calls.map(([said]) => [said.title, said.description])).toEqual([
    ['Game 10 was not started', 'Turn on “Start games from this app” in Settings.'],
  ])
})

it.each(['options', 'triangle'])('says what the game is beside a panel (%s)', async (button) => {
  await open('Bookshelf')
  await send('dock-home', 'focus')
  await pad(button)
  await wait(300)
  expect(at('title').text).toBe('Game 10')
})

it('opens the messages from the menu, and goes back to it', async () => {
  await open('Showcase')
  await send('dock-home', 'focus')
  await send('dock-messages', 'press')
  expect(view.find('messages')).not.toBeNull()
  await send('messages', 'back')
  expect(view.find('messages')).toBeNull()
  expect(at('title').text).toBe('Game 10')
})

it('works as before after a game that did not start', async () => {
  await open('Showcase')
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

it('shows the picture of a game while that starts, and the shelf again when it does not', async () => {
  await open('Showcase')
  let fail: (e: Error) => void = () => {}
  launch.mockReturnValueOnce(new Promise((_, no) => (fail = no)))
  await send('shelf', 'press')
  await wait(50)
  expect(at('starting').text).toBe('Game 10Starting…')
  expect(launch.mock.lastCall, 'the console changes to the game by itself').toEqual([
    { titleId: expect.any(String), ownTitleId: 'X', quick: true },
  ])
  fail(new Error('no'))
  await wait(50)
  expect(view.find('starting')).toBeNull()
  await open('Showcase')
  launch.mockResolvedValueOnce({ exit: true })
  await send('shelf', 'press')
  await wait(50)
  expect(launch.mock.lastCall?.[0]).toMatchObject({ quick: true })
  expect(exit).toHaveBeenCalledTimes(1)
  expect(view.find('starting'), 'until this app is gone').not.toBeNull()
  known = answer = installed.map((g) => ({ ...g, system: 'media' as const }))
  await open('Showcase', { hidden: ['recent', 'all'] })
  launch.mockResolvedValueOnce({ exit: true })
  await send('shelf', 'press')
  await wait(50)
  expect(launch).toHaveBeenCalledTimes(3)
  expect(launch.mock.lastCall?.[0], 'not for an app').toMatchObject({ quick: false })
})

it('shows the game that starts, also when a filter leaves that out by then', async () => {
  const { filters } = await import('@/components/shelf/home')
  for (const others of [{}, { PPSA00011: 'Playing' }]) {
    filters.all = { status: 'Playing' }
    await open('Showcase', { progress: { PPSA00010: 'Playing', ...others } })
    await pad('square')
    await wait(50)
    save.mockImplementationOnce((next) => {
      preferences = next
      return true
    })
    await send('game-status', 'press')
    let fail: (e: Error) => void = () => {}
    launch.mockReturnValueOnce(new Promise((_, no) => (fail = no)))
    await send('game-play', 'press')
    await wait(50)
    expect(launch.mock.lastCall?.[0]).toMatchObject({ titleId: 'PPSA00010' })
    // On the case that is drawn for it, too.
    expect(at('starting').text).toMatch(/^(Game 10)+Starting…$/)
    fail(new Error('no'))
    await wait(50)
    expect(view.find('starting')).toBeNull()
  }
})

it('starts the 3D shelf, and its guard, with the first game', async () => {
  cases3d = true
  known = answer = []
  await open('Showcase')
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
  await open('Showcase')
  await wait(1000)
  expect(toast).toHaveBeenCalledTimes(times)
  expect(view.find('play')).not.toBeNull()
})

it('sounds like the console when the shelf moves, and only then', async () => {
  await open('Showcase')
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
  await open('Showcase')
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

it('loops through Orbit and uses Down to change tabs', async () => {
  await open('Orbit')
  expect(view.find('orbit')).not.toBeNull()
  await key('left', 'down')
  await wait(400)
  expect(at('title').text).toBe('Game 23')
  await key('right', 'down')
  await wait(400)
  expect(at('title').text).toBe('Game 10')
  await key('down', 'down')
  expect(cue).toHaveBeenCalledWith('tab')
  expect(view.find('orbit')).toBeNull()
})

it('takes a held Down in Orbit for one press, whatever view the next tab has', async () => {
  await open('Orbit', { hidden: ['recent'] })
  await key('down', 'down')
  for (const ms of [350, 80, 80]) {
    await wait(ms)
    await key('down', 'down')
  }
  expect(cue.mock.calls).toEqual([['tab']])
  expect(view.find('actions'), 'and no page is open').not.toBeNull()
  await key('down', 'up')
  await key('down', 'down')
  expect(cue.mock.calls.length, 'another press counts').toBe(2)
})

it('keeps the focus on an empty ring, where Down leads to the next tab', async () => {
  known = answer = []
  await open('Orbit')
  await wait(1000)
  expect(view.find('orbit')).not.toBeNull()
  const down = view.ops
    .filter((op) => op[1] === at('shelf').id)
    .flatMap((op) => op.map((part) => (part as { nextFocusDown?: number } | null)?.nextFocusDown))
    .filter((id) => id !== undefined)
  expect(down.at(-1)).toBe(at('shelf').id)
})

describe('the page of a game', () => {
  const down = () => {
    const nodes = view.ops
      .filter((op) => op[1] === at('game-status').id)
      .flatMap((op) => op.map((part) => (part as { nextFocusDown?: number } | null)?.nextFocusDown))
      .filter((id) => id !== undefined)
    return nodes.at(-1)
  }
  const other = () => at('more-PPSA00011').id

  it('does not go on to the other games while the Down that opened it is held', async () => {
    await open('Showcase')
    await key('down', 'down')
    await wait(50)
    expect(down()).not.toBe(other())
    await wait(300)
    for (let i = 0; i < 10; i++) {
      await pad('down')
      await wait(80)
    }
    expect(down(), 'still held').not.toBe(other())
    await pad('down', 'up')
    await wait(1)
    expect(down()).toBe(other())
  })

  it('leads to the other games when it was opened another way', async () => {
    await open('Showcase')
    await pad('square')
    await wait(450)
    expect(down()).toBe(other())
  })
})

describe('cinema mode', () => {
  const page = () => at('cinema-page')
  const shown = () => /Game \d+/.exec(page().text)?.[0]
  const press = async (button: string) => {
    await send('cinema-page', 'key', { button, phase: 'down' })
    if (view.find('cinema')) await send('cinema-page', 'key', { button, phase: 'up' })
  }
  /** `old`: games of these numbers are for PS4. */
  const begin = async (others: object = {}, old: number[] = [], tab: string[] = []) => {
    known = answer = installed.map((g) => {
      const ps4 = old.some((n) => g.titleId.endsWith(`${n}`))
      const titleId = ps4 ? g.titleId.replace('PPSA', 'CUSA') : g.titleId
      const scene = `data://scenes/${titleId}.png`
      return { ...g, titleId, system: ps4 ? 'ps4' : 'ps5', scene }
    })
    await open('Showcase', others)
    for (const button of tab) await pad(button)
    await wait(50)
    await pad('r2')
    await wait(50)
  }

  it('shows the buttons with the first press, whichever it is', async () => {
    await begin()
    expect(shown()).toBe('Game 10')
    for (const button of ['down', 'square', 'right']) {
      await press(button)
      expect(shown(), button).toBe('Game 10')
      expect(view.find('details-title')).toBeNull()
      await wait(10_100)
    }
    await send('cinema-page', 'press')
    expect(launch).not.toHaveBeenCalled()
    await send('cinema-page', 'press')
    await wait(50)
    expect(launch).toHaveBeenCalledTimes(1)
    expect(view.find('cinema')).toBeNull()
  })

  it('goes on by itself, but not while its buttons are there', async () => {
    await begin()
    await wait(11_900)
    expect(shown()).toBe('Game 10')
    await send('cinema-page', 'press')
    await wait(5000)
    expect(shown(), 'the one that Cross was pressed on').toBe('Game 10')
    await send('cinema-page', 'press')
    await wait(50)
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ titleId: 'PPSA00010' }))
  })

  it('turns the page after twelve seconds, and has the music of what it shows', async () => {
    await begin()
    await wait(12_100)
    expect(shown()).not.toBe('Game 10')
    const number = shown()?.slice(5)
    expect(useMusic.mock.lastCall?.[0]).toBe(`PPSA000${number}`)
    await send('cinema', 'back')
    expect(useMusic.mock.lastCall?.[0]).toBe('PPSA00010')
    expect(at('title').text, 'the one it was opened from').toBe('Game 10')
  })

  it('takes a held button for one press', async () => {
    await begin()
    for (let i = 0; i < 5; i++) {
      await send('cinema-page', 'key', { button: 'down', phase: 'down' })
      await wait(80)
    }
    expect(view.find('details-title')).toBeNull()
    await send('cinema-page', 'key', { button: 'down', phase: 'up' })
    await press('down')
    expect(view.find('details-title')).not.toBeNull()
  })

  it('goes back to the game it showed, also when a filter leaves that out', async () => {
    const { filters } = await import('@/components/shelf/home')
    filters.all = { status: 'Playing' }
    await begin({ progress: { PPSA00010: 'Playing' } })
    await press('left')
    await press('right')
    const other = shown()
    expect(other).not.toBe('Game 10')
    await press('square')
    expect(at('details-title').text).toBe(other)
    await send('game-status', 'back')
    await wait(50)
    expect(view.find('details-title')).toBeNull()
    expect(at('title').text).toBe(other)
  })

  it('remembers a tab that has the game it starts', async () => {
    await begin({ hidden: ['recent'] }, [10], ['r1'])
    expect(shown(), 'the tab of PS5 games').toBe('Game 11')
    await press('right')
    for (let i = 0; i < 12 && shown() !== 'Game 10'; i++) await press('right')
    expect(shown()).toBe('Game 10')
    await send('cinema-page', 'press')
    await wait(50)
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ titleId: 'CUSA00010' }))
    const places = writeSettings.mock.calls.map(([{ data }]) => data.place).filter(Boolean)
    expect(places.at(-1)).toEqual({ shelf: 'all', game: 'CUSA00010' })
  })
})
