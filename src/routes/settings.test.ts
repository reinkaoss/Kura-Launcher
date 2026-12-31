import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type FunctionComponent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings, type Settings } from '@/lib/settings'

const navigate = vi.fn(async () => {})
const toast = vi.fn()
const update = vi.fn<(patch: Partial<Settings>) => Promise<boolean>>()
let settings: Settings
/** What the program on the console does, until a test says otherwise. */
let runs = 'off'
const home = {
  state: vi.fn(async () => ({ mode: runs })),
  set: vi.fn(async ({ mode }: { mode: string }) => {
    runs = mode
    return { mode }
  }),
}
let online = false
/** What GitHub says the newest release is, or that it is not known. */
const latestRelease = vi.fn(async (): Promise<string | null> => null)
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ navigate }),
}))
vi.mock('@prosperokit/native/client', () => ({
  custom: { home },
  // L2 is not held.
  pad: { state: async () => ({ buttons: 0, connected: true, intercepted: false }) },
}))
vi.mock('@/components/ui/switch', async () => {
  const { Text } = await import('@prosperokit/react')
  return {
    Switch: ({ checked }: { checked: boolean }) =>
      createElement(Text, null, checked ? 'switched on' : 'switched off'),
  }
})
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('@/server/update', () => ({ latestRelease }))
/** Whether it is the turn of one that nobody waits for: see `lookLater`. */
let turn: Promise<void> = Promise.resolve()
const lookLater = vi.fn(async (_: QueryClient, look: () => Promise<unknown>) => {
  await turn
  return look()
})
vi.mock('@/lib/look-ups', () => ({ lookLater }))
vi.mock('@/components/shelf/appearance', () => ({ Appearance: () => null }))
vi.mock('@/components/shelf/keyboard', () => ({ askText: async () => 'a key' }))
vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings, update, read: async () => settings }),
  useOnline: () => online,
}))

async function open(platform: 'ps5' | 'host') {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform, titleId: 'X', version: '1', uptimeMs: 0 }
  const { Route } = await import('./settings')
  const view = renderNative(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Route.options.component as FunctionComponent),
    ),
    { bridge },
  )
  const row = (key: string) => {
    const found = view.find(`settings-item-${key}`)
    if (!found) throw new Error(`There is no row ${key}.`)
    return found
  }
  return { ...view, row }
}

describe('Settings', () => {
  beforeEach(() => {
    // The platform is asked for once.
    vi.resetModules()
    vi.clearAllMocks()
    // Also what a test has it say that was never asked for.
    home.state.mockReset()
    home.set.mockReset()
    latestRelease.mockReset()
    latestRelease.mockResolvedValue(null)
    turn = Promise.resolve()
    settings = defaultSettings
    online = false
    runs = 'off'
    // What is saved is what every page has from then on.
    update.mockImplementation(async (patch) => {
      settings = { ...settings, ...patch }
      return true
    })
  })

  describe('the version', () => {
    const shown = async () => {
      const view = await open('ps5')
      for (let turn = 0; turn < 3; turn++) await act(async () => {})
      return view.find('version')?.text
    }

    it('is on the page, and nothing is asked while going online is off', async () => {
      latestRelease.mockResolvedValue('9.9.9')
      expect(await shown()).toBe('Version 0.0.1')
      expect(latestRelease).not.toHaveBeenCalled()
    })

    it('says that a later release is out, once going online is on', async () => {
      online = true
      latestRelease.mockResolvedValue('0.0.2')
      expect(await shown()).toBe('Version 0.0.1 · 0.0.2 is out: github.com/reinkaoss/Kura-Launcher')
      // Once each time the app is started, however often the page is opened.
      expect(await shown()).toContain('0.0.2 is out')
      expect(latestRelease).toHaveBeenCalledTimes(1)
    })

    it('is asked for only when it is its turn among the look-ups', async () => {
      online = true
      latestRelease.mockResolvedValue('0.0.2')
      let itsTurn = () => {}
      turn = new Promise((now) => {
        itsTurn = now
      })
      expect(await shown(), 'a look-up is under way, or the marker of a start is there').toBe(
        'Version 0.0.1',
      )
      expect(latestRelease).not.toHaveBeenCalled()
      expect(lookLater).toHaveBeenCalledTimes(1)
      await act(async () => itsTurn())
      expect(await shown()).toContain('0.0.2 is out')
      expect(latestRelease).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['the same one', async () => '0.0.1'],
      ['an older one', async () => '0.0.0'],
      ['none that is known', async () => null],
      ['no answer', async () => Promise.reject(new Error('offline'))],
    ])('says nothing more with %s', async (_, answer) => {
      online = true
      latestRelease.mockImplementation(answer)
      expect(await shown()).toBe('Version 0.0.1')
    })
  })

  it.each([
    [{ effects: true, music: true }, 'Effects and music', { effects: true, music: false }],
    [{ effects: true, music: false }, 'Effects only', { effects: false, music: true }],
    [{ effects: false, music: true }, 'Music only', { effects: false, music: false }],
    [{ effects: false, music: false }, 'Off', { effects: true, music: true }],
  ])('says what is heard, and goes on to the next: %s', async (sounds, name, next) => {
    settings = { ...defaultSettings, ...sounds }
    const { row, fireEvent } = await open('ps5')
    expect(row('sounds').text).toContain(name)
    await act(async () => fireEvent(row('sounds'), 'press'))
    expect(update.mock.calls).toEqual([[next]])
  })

  it.each([
    [{}, 'switched on', { launching: false }],
    [{ launching: false }, 'switched off', { launching: true }],
  ])('starting games is one switch: %s', async (saved, shown, next) => {
    settings = { ...defaultSettings, ...saved }
    const { row, fireEvent } = await open('ps5')
    expect(row('launching').text.endsWith(shown)).toBe(true)
    expect(row('launching').text, 'no way of starting to choose').not.toMatch(/Quick|test/)
    await act(async () => fireEvent(row('launching'), 'press'))
    expect(update.mock.calls).toEqual([[next]])
  })

  it('says that the key is saved only when it is', async () => {
    const { row, fireEvent } = await open('ps5')
    update.mockResolvedValue(false)
    await act(async () => fireEvent(row('cover-key'), 'press'))
    expect(update).toHaveBeenCalledWith({ steamGridDbKey: 'a key' })
    expect(toast).not.toHaveBeenCalled()
    update.mockResolvedValue(true)
    await act(async () => fireEvent(row('cover-key'), 'press'))
    expect(toast).toHaveBeenCalledWith('Your SteamGridDB key is saved.')
  })

  it('returns to the row that led to another page, once', async () => {
    const first = await open('ps5')
    expect(first.row('appearance').props.autoFocus).toBe(true)
    first.fireEvent(first.row('tab-names'), 'press')
    expect(navigate).toHaveBeenCalledWith({ to: '/tabs' })
    first.unmount()
    const back = await open('ps5')
    expect(back.row('tab-names').props.autoFocus).toBe(true)
    expect(back.row('appearance').props.autoFocus).not.toBe(true)
    back.unmount()
    expect((await open('ps5')).row('appearance').props.autoFocus).toBe(true)
  })

  describe('opening by itself', () => {
    const open_ = async () => {
      const view = await open('ps5')
      await act(async () => {})
      const switched = () => view.row('home').text.endsWith('switched on')
      const press = () => act(async () => view.fireEvent(view.row('home'), 'press'))
      return { ...view, switched, press }
    }

    it('shows what runs on the console, and saves how it was left', async () => {
      const { press, switched } = await open_()
      expect(switched()).toBe(false)
      expect(update, 'looking at it changes nothing').not.toHaveBeenCalled()
      await press()
      expect(home.set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
      expect(toast.mock.lastCall?.[0].description).toContain('open it once')
      expect(switched()).toBe(true)
      expect(update.mock.calls).toEqual([[{ homeMode: 'stay' }]])
      await press()
      expect(home.set.mock.lastCall).toEqual([{ mode: 'off', ownTitleId: 'X' }])
      expect(toast).toHaveBeenLastCalledWith('This app no longer comes back by itself.')
      expect(switched()).toBe(false)
      expect(update.mock.calls).toEqual([[{ homeMode: 'stay' }], [{ homeMode: 'off' }]])
    })

    it('saves nothing that the console has not said', async () => {
      settings = { ...defaultSettings, homeMode: 'off' }
      const { press, switched } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      // It does not say what it does.
      home.set.mockRejectedValueOnce(Object.assign(new Error('late'), { code: 'EHOME' }))
      home.state.mockRejectedValueOnce(new Error('silent'))
      await press()
      expect(switched()).toBe(true)
      expect(update).not.toHaveBeenCalled()
    })

    it('leaves it as it was when it could not be turned off', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      runs = 'stay'
      const { press, switched } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('late'), { code: 'EHOME' }))
      await press()
      expect(switched()).toBe(true)
      // Off was saved first, and is taken back as the program still runs.
      expect(update.mock.calls).toEqual([[{ homeMode: 'off' }], [{ homeMode: 'stay' }]])
      expect(settings.homeMode).toBe('stay')
    })

    it('switches nothing off when that cannot be saved', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      runs = 'stay'
      const { press, switched } = await open_()
      // That is said on screen by whoever saves.
      update.mockResolvedValueOnce(false)
      await press()
      expect(home.set, 'or the app would start it again the next time').not.toHaveBeenCalled()
      expect(switched()).toBe(true)
      expect(toast).not.toHaveBeenCalled()
      // The switch works again afterwards, and off is saved before the program is told.
      const order: string[] = []
      update.mockImplementationOnce(async (patch) => {
        order.push('saved')
        settings = { ...settings, ...patch }
        return true
      })
      home.set.mockImplementationOnce(async ({ mode }) => {
        order.push('told')
        runs = mode
        return { mode }
      })
      await press()
      expect(order).toEqual(['saved', 'told'])
      expect(home.set.mock.calls).toEqual([[{ mode: 'off', ownTitleId: 'X' }]])
      expect(switched()).toBe(false)
      expect(settings.homeMode).toBe('off')
    })

    it('saves that it is on when it had started after all', async () => {
      const { press, switched } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('late'), { code: 'EHOME' }))
      home.state.mockResolvedValueOnce({ mode: 'stay' })
      await press()
      expect(switched()).toBe(true)
      expect(update.mock.calls).toEqual([[{ homeMode: 'stay' }]])
    })

    it('saves that it is off when only the program could not keep that', async () => {
      settings = { ...defaultSettings, homeMode: 'stay' }
      home.state.mockResolvedValueOnce({ mode: 'stay' })
      const { press, switched } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('not saved'), { code: 'EKEEP' }))
      await press()
      expect(switched()).toBe(false)
      // Or the app would start it again, now or the next time it is opened.
      expect(update.mock.calls).toEqual([[{ homeMode: 'off' }]])
      await act(async () => {})
      expect(home.set).toHaveBeenCalledTimes(1)
    })

    describe('when it was left on and the console was restarted', () => {
      beforeEach(() => {
        settings = { ...defaultSettings, homeMode: 'stay' }
      })
      /** Until everything that was asked has been answered. */
      const calm = async () => {
        for (let turn = 0; turn < 5; turn++) await act(async () => {})
      }

      it('is on again when this page is opened before the shelf has seen to it', async () => {
        let started = (_: { mode: string }) => {}
        home.set.mockReturnValueOnce(
          new Promise((resolve) => {
            started = resolve
          }),
        )
        const { row, switched, press } = await open_()
        await calm()
        expect(home.set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
        expect(switched()).toBe(false)
        expect(row('home').text).toContain('One moment…')
        // Nothing else is sent meanwhile.
        await press()
        expect(home.set).toHaveBeenCalledTimes(1)
        runs = 'stay'
        await act(async () => started({ mode: 'stay' }))
        await calm()
        expect(switched()).toBe(true)
        expect(row('home').text).not.toContain('One moment…')
        expect(toast).not.toHaveBeenCalled()
        expect(update).not.toHaveBeenCalled()
      })

      it('says once why it is not on, and stays saved for the next time', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        home.set.mockRejectedValueOnce(Object.assign(new Error('refused'), { code: 'ENOLOADER' }))
        const first = await open_()
        await calm()
        expect(toast.mock.calls.map(([said]) => [said.title, said.description])).toEqual([
          ['“Use as home screen” is not on yet', 'No payload loader (port 9021) is running.'],
        ])
        expect(first.switched()).toBe(false)
        expect(first.row('home').text).not.toContain('One moment…')
        expect(update).not.toHaveBeenCalled()
        first.unmount()
        // However often the page is opened, until the app is started anew.
        const { press, switched } = await open_()
        await calm()
        expect(home.set).toHaveBeenCalledTimes(1)
        expect(toast).toHaveBeenCalledTimes(1)
        // The switch itself is as ever.
        await press()
        expect(home.set).toHaveBeenCalledTimes(2)
        expect(switched()).toBe(true)
      })

      it('is left off when it cannot be turned on by hand either', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})
        home.set.mockRejectedValue(Object.assign(new Error('refused'), { code: 'ENOLOADER' }))
        const { press, switched } = await open_()
        await calm()
        expect(update, 'by itself it stays saved').not.toHaveBeenCalled()
        await press()
        expect(toast.mock.lastCall?.[0].title).toBe('It could not be turned on')
        expect(switched()).toBe(false)
        // Or the app would say so each time it is opened, with no way to end that.
        expect(update.mock.calls).toEqual([[{ homeMode: 'off' }]])
      })

      it('sends nothing by itself while games are not started from this app', async () => {
        settings = { ...settings, launching: false }
        const { press, switched } = await open_()
        await calm()
        expect(home.set).not.toHaveBeenCalled()
        expect(toast.mock.calls.map(([said]) => said.description)).toEqual([
          'While “Start games from this app” is off, this app does not turn it on by itself. Use the switch in Settings.',
        ])
        expect(switched()).toBe(false)
        expect(update).not.toHaveBeenCalled()
        // The switch itself is the way then.
        await press()
        expect(home.set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
        expect(switched()).toBe(true)
      })

      it('is left alone in the preview', async () => {
        await open('host')
        await calm()
        expect(home.state).not.toHaveBeenCalled()
        expect(home.set).not.toHaveBeenCalled()
      })
    })

    it('turns off what an older version has started, and is whole when it is on again', async () => {
      home.state.mockResolvedValueOnce({ mode: 'on' })
      const { press, switched } = await open_()
      expect(switched()).toBe(true)
      await press()
      await press()
      expect(home.set.mock.calls.map(([{ mode }]) => mode)).toEqual(['off', 'stay'])
    })

    it('says so when there is no payload loader, and stays off', async () => {
      const { press } = await open_()
      home.set.mockRejectedValueOnce(Object.assign(new Error('refused'), { code: 'ENOLOADER' }))
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      await press()
      expect(toast.mock.lastCall?.[0].description).toContain('port 9021')
      expect(log).toHaveBeenCalled()
      await press()
      expect(home.set.mock.lastCall).toEqual([{ mode: 'stay', ownTitleId: 'X' }])
    })

    it('looks again after something went wrong', async () => {
      const { press } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('late'), { code: 'EHOME' }))
      home.state.mockResolvedValueOnce({ mode: 'stay' })
      await press()
      expect(toast.mock.lastCall?.[0].description).toContain('restart the console')
      // It had started after all.
      await press()
      expect(home.set.mock.lastCall).toEqual([{ mode: 'off', ownTitleId: 'X' }])
    })

    it.each([
      ['off', 'It could not be turned on', false],
      ['stay', 'It could not be turned off', true],
    ])('stays %s when a change was not saved', async (mode, title, on) => {
      home.state.mockResolvedValueOnce({ mode }).mockResolvedValueOnce({ mode })
      const { press, switched } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('not saved'), { code: 'ESAVE' }))
      await press()
      expect(toast.mock.lastCall?.[0].title).toBe(title)
      expect(toast.mock.lastCall?.[0].description).toContain('nothing has changed')
      expect(switched()).toBe(on)
    })

    it.each(['ENOLOADER', 'ESAVE', 'EHOME'])('can always be switched off: %s', async (code) => {
      home.state.mockResolvedValueOnce({ mode: 'stay' }).mockResolvedValueOnce({ mode: 'stay' })
      const { press } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('no'), { code }))
      await press()
      await press()
      expect(home.set.mock.calls.map(([{ mode }]) => mode)).toEqual(['off', 'off'])
    })

    it('does not promise that it stays off when that was not saved', async () => {
      home.state.mockResolvedValueOnce({ mode: 'stay' })
      const { press } = await open_()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      home.set.mockRejectedValueOnce(Object.assign(new Error('not saved'), { code: 'EKEEP' }))
      await press()
      expect(toast.mock.lastCall?.[0].title).toBe('It is off now')
    })

    it('can be switched off when the program is there but does not answer', async () => {
      home.state.mockRejectedValueOnce(new Error('silent'))
      const { press } = await open_()
      await press()
      expect(home.set.mock.lastCall).toEqual([{ mode: 'off', ownTitleId: 'X' }])
    })

    it('sends one thing at a time', async () => {
      const { press } = await open_()
      let done = (_: { mode: string }) => {}
      home.set.mockReturnValueOnce(
        new Promise((resolve) => {
          done = resolve
        }),
      )
      await press()
      await press()
      expect(home.set).toHaveBeenCalledTimes(1)
      await act(async () => done({ mode: 'on' }))
    })

    it('is not asked for in the preview', async () => {
      const { row } = await open('host')
      expect(row('home').props.disabled).toBe(true)
      expect(home.state).not.toHaveBeenCalled()
    })
  })

  it('has every switch on a console with the 3D shelf', async () => {
    const { row } = await open('ps5')
    expect(row('onlineArt').props.disabled).not.toBe(true)
    expect(row('onlineArt').text).toContain('PlayStation is never contacted.')
    expect(row('cover-key').text).toContain('once “Look for artwork online” is on.')
    expect(row('lightBar').props.disabled).not.toBe(true)
  })

  it('allows artwork opt-in in the preview and dims the light on the flat shelf', async () => {
    settings = { ...defaultSettings, cases3d: false }
    online = true
    const { row } = await open('host')
    expect(row('onlineArt').props.disabled).toBeFalsy()
    expect(row('onlineArt').text).toContain('When enabled')
    expect(row('cover-key').text).toContain('logos are found.')
    expect(row('lightBar').props.disabled).toBe(true)
  })
})
