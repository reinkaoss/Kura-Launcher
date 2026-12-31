import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings, type Settings } from './settings'

/** What the program on the console does, or that it does not say. */
let runs: 'off' | 'on' | 'stay' | Error = 'off'
const home = {
  state: vi.fn(async () => {
    if (runs instanceof Error) throw runs
    return { mode: runs }
  }),
  renew: vi.fn(async (_: { ownTitleId: string }) => ({ renewed: false })),
  set: vi.fn(async ({ mode }: { mode: 'off' | 'stay'; ownTitleId: string }) => {
    runs = mode
    return { mode }
  }),
}
/** What is saved, and whether it can be read. */
let settings: Settings
let readable = true
const update = vi.fn(async (patch: Partial<Settings>) => {
  settings = { ...settings, ...patch }
  return true
})
const read = vi.fn(async () => {
  if (!readable) throw new Error('not read')
  return settings
})
const toast = vi.fn()
let starting = false
/** L2 was held while the app opened. */
let held = false
vi.mock('@prosperokit/native/client', () => ({ custom: { home } }))
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('./library', () => ({ useSettings: () => ({ settings, update, read }) }))
vi.mock('./safe-start', () => ({ useStarting: () => starting, heldAtStart: async () => held }))

/** The shelf is there, and no game is being started. */
let ready = true
let again = () => {}
let close = () => {}
let hooks: typeof import('./home')

/** What a game waits for before it is started. */
let beforeAGame: () => Promise<void>

function Shelf() {
  const [, draw] = useState(0)
  again = () => draw((n) => n + 1)
  beforeAGame = hooks.useNewestHome(ready)
  return null
}

/** The switch, as the page with the settings has it. */
let page: ReturnType<typeof hooks.useHome>

function Page() {
  const [, draw] = useState(0)
  again = () => draw((n) => n + 1)
  page = hooks.useHome()
  return null
}

/** Opens the page with the settings, in the app as it is. */
function showPage() {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform: 'ps5', titleId: 'X', version: '1', uptimeMs: 0 }
  close = renderNative(createElement(Page), { bridge }).unmount
}

/** Opens the page with the shelf. */
function show(platform: 'ps5' | 'host' = 'ps5') {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform, titleId: 'X', version: '1', uptimeMs: 0 }
  close = renderNative(createElement(Shelf), { bridge }).unmount
}

/** Starts the app anew: what it has done once, it may do once more. */
async function open(platform: 'ps5' | 'host' = 'ps5') {
  vi.resetModules()
  hooks = await import('./home')
  show(platform)
}
const wait = (ms = 5000) => act(() => vi.advanceTimersByTimeAsync(ms))
const sent = () => home.set.mock.calls.map(([asked]) => asked)
const saved = () => update.mock.calls.map(([patch]) => patch)

describe('the switch that was left on, after a restart of the console', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    // Back to what the console does by itself.
    for (const asked of Object.values(home)) asked.mockReset()
    runs = 'off'
    settings = defaultSettings
    readable = true
    starting = false
    held = false
    ready = true
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })
  afterEach(() => {
    close()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('is on again by itself a few seconds after the shelf is there', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    await open()
    await wait(3900)
    expect(home.renew, 'the shelf comes first').not.toHaveBeenCalled()
    expect(sent()).toEqual([])
    await wait(200)
    expect(home.renew.mock.calls).toEqual([[{ ownTitleId: 'X' }]])
    expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
    // An older one is replaced before it is asked what runs.
    expect(home.renew.mock.invocationCallOrder[0]).toBeLessThan(
      home.state.mock.invocationCallOrder[0] ?? 0,
    )
    // Like any setting: it is not said, and it stays saved as it was.
    expect(toast).not.toHaveBeenCalled()
    expect(saved()).toEqual([])
  })

  it('is done once each time the app is started', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    await open()
    await wait()
    // It has ended since, by itself or because it was switched off elsewhere.
    runs = 'off'
    await wait(60_000)
    close()
    show()
    await wait(60_000)
    expect(home.renew).toHaveBeenCalledTimes(1)
    expect(sent()).toHaveLength(1)
    await open()
    await wait()
    expect(sent()).toHaveLength(2)
  })

  it.each([
    ['off', { homeMode: 'off' }],
    ['never switched', {}],
  ] as const)('sends nothing where it was left %s', async (_, left) => {
    settings = { ...defaultSettings, ...left }
    await open()
    await wait(60_000)
    expect(home.renew).toHaveBeenCalledTimes(1)
    expect(sent()).toEqual([])
    expect(saved()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it('saves that it is on where one runs in the way of the switch and nothing is saved', async () => {
    // Switched on with a version of this app that did not save it.
    runs = 'stay'
    await open()
    await wait()
    expect(saved()).toEqual([{ homeMode: 'stay' }])
    expect(sent()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it.each([
    // Switched off here, and started once more by an autoload list that still holds it.
    ['stay', { homeMode: 'off' }],
    // Only ever started by an autoload list, never by the switch.
    ['on', {}],
    ['on', { homeMode: 'off' }],
  ] as const)('does not take one that runs (%s) for the switch left on: %j', async (mode, left) => {
    runs = mode
    settings = { ...defaultSettings, ...left }
    await open()
    await wait()
    expect(saved()).toEqual([])
    close()
    // Taken off that list, and the console restarted: the app does not start it instead.
    runs = 'off'
    await open()
    await wait(60_000)
    expect(sent()).toEqual([])
    expect(saved()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it('sends nothing by itself in a safe start', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    held = true
    await open()
    await wait(60_000)
    await act(() => beforeAGame())
    expect(home.renew, 'an older one is left alone too').not.toHaveBeenCalled()
    expect(sent()).toEqual([])
    // It stays as it was left, for the next time the app is opened.
    expect(saved()).toEqual([])
    close()
    held = false
    await open()
    await wait()
    expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
  })

  it('leaves the switch to the hand in a safe start', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    held = true
    vi.resetModules()
    hooks = await import('./home')
    showPage()
    await wait(0)
    await wait(0)
    expect(sent()).toEqual([])
    expect([page.on, page.busy]).toEqual([false, false])
    await act(() => page.flip())
    expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
    expect(page.on).toBe(true)
  })

  it('asks what runs only after an older one has been replaced', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    runs = 'on'
    let renewed = (_: { renewed: boolean }) => {}
    home.renew.mockReturnValueOnce(
      new Promise((resolve) => {
        renewed = resolve
      }),
    )
    await open()
    await wait(4100)
    expect(home.renew).toHaveBeenCalledTimes(1)
    // The older one has left and the new one does not listen yet: nothing answers on its port.
    runs = 'off'
    void beforeAGame()
    await wait(0)
    expect(home.state, 'or a second one would be sent beside it').not.toHaveBeenCalled()
    expect(sent()).toEqual([])
    runs = 'stay'
    await act(async () => renewed({ renewed: true }))
    await wait(0)
    expect(home.state).toHaveBeenCalled()
    expect(sent()).toEqual([])
  })

  it('sends one only when the switch is pressed while the marker of a start is there', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    starting = true
    // The loader takes its time, and nothing listens for the program meanwhile.
    let started = (_: { mode: 'stay' }) => {}
    home.set.mockReturnValueOnce(
      new Promise((resolve) => {
        started = resolve
      }),
    )
    vi.resetModules()
    hooks = await import('./home')
    showPage()
    await wait(0)
    expect([page.on, page.known, page.busy]).toEqual([false, true, false])
    await act(async () => {
      void page.flip()
    })
    await wait(0)
    expect(sent()).toHaveLength(1)
    // The marker goes while the loader is still at it.
    starting = false
    await act(async () => again())
    await wait(0)
    expect(sent(), 'none beside it').toHaveLength(1)
    runs = 'stay'
    await act(async () => started({ mode: 'stay' }))
    await wait(0)
    expect(page.on).toBe(true)
    // Nor from the shelf afterwards: the press has settled it.
    close()
    show()
    await wait(60_000)
    expect(sent()).toHaveLength(1)
  })

  it('leaves one that runs and is saved as it is', async () => {
    runs = 'stay'
    settings = { ...defaultSettings, homeMode: 'stay' }
    await open()
    await wait(60_000)
    expect(sent()).toEqual([])
    expect(saved()).toEqual([])
  })

  it('sends nothing by itself while games are not started from this app', async () => {
    settings = { ...defaultSettings, homeMode: 'stay', launching: false }
    await open()
    await wait(60_000)
    expect(sent()).toEqual([])
    expect(toast.mock.calls).toEqual([
      [
        {
          title: '“Use as home screen” is not on yet',
          description:
            'While “Start games from this app” is off, this app does not turn it on by itself. Use the switch in Settings.',
          duration: 8000,
        },
      ],
    ])
    // It stays as it was left, for when games are started from here again.
    expect(saved()).toEqual([])
    expect(settings.homeMode).toBe('stay')
  })

  it('does not hide one that runs while games are not started from this app', async () => {
    runs = 'stay'
    settings = { ...defaultSettings, launching: false }
    await open()
    await wait()
    expect(saved()).toEqual([{ homeMode: 'stay' }])
    expect(sent()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it('waits while the marker of a start may be there', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    starting = true
    await open()
    await wait(60_000)
    expect(home.renew).not.toHaveBeenCalled()
    expect(home.state).not.toHaveBeenCalled()
    expect(sent()).toEqual([])
    starting = false
    await act(async () => again())
    await wait()
    expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
  })

  it('sends nothing while a game is being started, and sees to it afterwards', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    let renewed = (_: { renewed: boolean }) => {}
    home.renew.mockReturnValueOnce(
      new Promise((resolve) => {
        renewed = resolve
      }),
    )
    await open()
    await wait()
    expect(home.renew).toHaveBeenCalledTimes(1)
    // ✕ is pressed while the console is still being asked.
    ready = false
    await act(async () => again())
    await act(async () => renewed({ renewed: false }))
    await wait(60_000)
    expect(sent()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
    // The game did not start after all, and the app is still open.
    ready = true
    await act(async () => again())
    await wait()
    expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
    expect(home.renew).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['ENOLOADER', 'No payload loader (port 9021) is running.'],
    ['EHOME', 'The program did not answer. Use the switch in Settings, or restart the console.'],
  ])(
    'says once why it is not on, and tries again the next time the app is started: %s',
    async (code, why) => {
      const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
      settings = { ...defaultSettings, homeMode: 'stay' }
      home.set.mockRejectedValueOnce(Object.assign(new Error('refused'), { code }))
      await open()
      await wait()
      expect(toast.mock.calls).toEqual([
        [
          {
            title: '“Use as home screen” is not on yet',
            description: why,
            variant: 'destructive',
            duration: 8000,
          },
        ],
      ])
      expect(log).toHaveBeenCalled()
      await wait(120_000)
      close()
      show()
      await wait(120_000)
      expect(sent(), 'no second try').toHaveLength(1)
      expect(toast).toHaveBeenCalledTimes(1)
      // It is still saved as it was left.
      expect(saved()).toEqual([])
      expect(settings.homeMode).toBe('stay')
      // The loader runs by then.
      await open()
      await wait()
      expect(sent()).toHaveLength(2)
      expect(toast).toHaveBeenCalledTimes(1)
    },
  )

  it('does nothing when the console does not say what runs', async () => {
    runs = new Error('silent')
    settings = { ...defaultSettings, homeMode: 'stay' }
    await open()
    await wait(60_000)
    expect(home.state).toHaveBeenCalledTimes(1)
    expect(sent()).toEqual([])
    expect(saved()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it('does nothing when what is saved cannot be read', async () => {
    runs = 'stay'
    readable = false
    await open()
    await wait(60_000)
    expect(sent()).toEqual([])
    expect(saved()).toEqual([])
    expect(toast).not.toHaveBeenCalled()
  })

  it('still has an older one replaced, whatever is saved', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {})
    runs = 'stay'
    settings = { ...defaultSettings, homeMode: 'stay' }
    home.renew.mockResolvedValueOnce({ renewed: true })
    await open()
    await wait()
    expect(log).toHaveBeenCalledWith('home: an older program was replaced')
    expect(sent()).toEqual([])
  })

  it('is left alone in the preview', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    await open('host')
    await wait(60_000)
    await act(() => beforeAGame())
    expect(home.renew).not.toHaveBeenCalled()
    expect(home.state).not.toHaveBeenCalled()
    expect(sent()).toEqual([])
  })

  describe('before a game that is started sooner', () => {
    /** ✕ is pressed: from then on the shelf leaves the loader alone. */
    async function press() {
      ready = false
      await act(async () => again())
      let waited = false
      void beforeAGame().then(() => {
        waited = true
      })
      await wait(0)
      return () => waited
    }

    it('is on again first, and that was it for this time', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      let started = (_: { mode: 'stay' }) => {}
      home.set.mockReturnValueOnce(
        new Promise((resolve) => {
          started = resolve
        }),
      )
      await open()
      await wait(1000)
      const waited = await press()
      expect(sent()).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
      expect(waited(), 'the game is not asked for meanwhile').toBe(false)
      await act(async () => started({ mode: 'stay' }))
      expect(waited()).toBe(true)
      // The game did not start after all: an older one is still looked for, and that is all.
      ready = true
      await act(async () => again())
      await wait(60_000)
      expect(home.renew).toHaveBeenCalledTimes(1)
      expect(sent()).toHaveLength(1)
      expect(toast).not.toHaveBeenCalled()
    })

    it('does not keep the game waiting for long', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      home.set.mockReturnValueOnce(new Promise(() => {}))
      await open()
      const waited = await press()
      await wait(4900)
      expect(waited()).toBe(false)
      await wait(200)
      expect(waited()).toBe(true)
    })

    it.each([
      ['it was left off', { homeMode: 'off' }, 'off'],
      ['it was never switched', {}, 'off'],
      ['games are not started from this app', { homeMode: 'stay', launching: false }, 'off'],
      ['one runs already', { homeMode: 'stay' }, 'stay'],
    ] as const)('sends nothing where %s', async (_, left, mode) => {
      settings = { ...defaultSettings, ...left }
      runs = mode
      await open()
      const waited = await press()
      expect(waited()).toBe(true)
      expect(sent()).toEqual([])
    })

    it('asks nothing once the shelf has seen to it', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      await open()
      await wait()
      expect(home.state).toHaveBeenCalledTimes(1)
      const waited = await press()
      expect(waited()).toBe(true)
      expect(home.state).toHaveBeenCalledTimes(1)
      expect(sent()).toHaveLength(1)
    })
  })
})

describe('a press on the switch that does not go through', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    for (const asked of Object.values(home)) asked.mockReset()
    runs = 'off'
    settings = defaultSettings
    readable = true
    starting = false
    held = false
    ready = true
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    close()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  /** Opens the page with the settings in an app that is started anew. */
  async function openPage() {
    vi.resetModules()
    hooks = await import('./home')
    showPage()
    await wait(0)
    await wait(0)
  }
  const late = () => Object.assign(new Error('late'), { code: 'EHOME' })

  it('leaves a saved off as it is when one that an autoload list started cannot be turned off', async () => {
    runs = 'stay'
    settings = { ...defaultSettings, homeMode: 'off' }
    await openPage()
    expect(page.on).toBe(true)
    home.set.mockRejectedValueOnce(late())
    await act(() => page.flip())
    // Off is saved once more before the program is told, and nothing is written over it.
    expect(saved()).toEqual([{ homeMode: 'off' }])
    expect(settings.homeMode).toBe('off')
    expect(page.on, 'it still runs').toBe(true)
    close()
    // Taken off the list, and the console restarted.
    home.set.mockClear()
    runs = 'off'
    await open()
    await wait()
    expect(sent()).toEqual([])
  })

  it('does not take one that says on for the switch when it cannot be turned off', async () => {
    runs = 'on'
    await openPage()
    expect(page.on).toBe(true)
    home.set.mockRejectedValueOnce(late())
    await act(() => page.flip())
    // Saved as it was before the press: not at all.
    expect(saved()).toEqual([{ homeMode: 'off' }, { homeMode: undefined }])
    expect(settings.homeMode).toBeUndefined()
    close()
    home.set.mockClear()
    runs = 'off'
    await open()
    await wait()
    expect(sent()).toEqual([])
  })

  it('saves the switch left on as on again when it cannot be turned off', async () => {
    runs = 'stay'
    settings = { ...defaultSettings, homeMode: 'stay' }
    await openPage()
    home.set.mockRejectedValueOnce(late())
    await act(() => page.flip())
    expect(saved()).toEqual([{ homeMode: 'off' }, { homeMode: 'stay' }])
    expect(page.on).toBe(true)
  })

  it('is not joined by a second one when the page is left while it is under way', async () => {
    settings = { ...defaultSettings, homeMode: 'stay' }
    starting = true
    home.set.mockReturnValueOnce(new Promise(() => {}))
    await openPage()
    expect([page.on, page.busy]).toEqual([false, false])
    await act(async () => {
      void page.flip()
    })
    await wait(0)
    expect(sent()).toHaveLength(1)
    // Back to the shelf while the loader is still at it, and the marker goes.
    close()
    starting = false
    show()
    await wait(60_000)
    expect(sent(), 'none beside it').toHaveLength(1)
  })

  it.each([
    [true, 'open it once'],
    [false, undefined],
  ])(
    'promises to be on again after a restart only where it will be (games started here: %s)',
    async (launching, promise) => {
      settings = { ...defaultSettings, launching }
      await openPage()
      home.set.mockImplementationOnce(async ({ mode }) => {
        runs = mode
        return { mode }
      })
      await act(() => page.flip())
      const { description } = toast.mock.lastCall?.[0] ?? {}
      expect(description).toContain('It comes back after a game and after the PS button.')
      expect(description.includes('open it once')).toBe(promise !== undefined)
    },
  )
})
