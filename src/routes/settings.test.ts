import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, type FunctionComponent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings, type Settings } from '@/lib/settings'

const navigate = vi.fn(async () => {})
const toast = vi.fn()
const update = vi.fn<(patch: Partial<Settings>) => Promise<boolean>>()
let settings: Settings
const home = {
  state: vi.fn(async () => ({ mode: 'off' })),
  set: vi.fn(async ({ mode }: { mode: string }) => ({ mode })),
}
let online = false
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ navigate }),
}))
vi.mock('@prosperokit/native/client', () => ({ custom: { home } }))
vi.mock('@/components/ui/switch', async () => {
  const { Text } = await import('@prosperokit/react')
  return {
    Switch: ({ checked }: { checked: boolean }) =>
      createElement(Text, null, checked ? 'switched on' : 'switched off'),
  }
})
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('@/components/shelf/appearance', () => ({ Appearance: () => null }))
vi.mock('@/components/shelf/keyboard', () => ({ askText: async () => 'a key' }))
vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings, update }),
  useOnline: () => online,
}))

async function open(platform: 'ps5' | 'host') {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform, titleId: 'X', version: '1', uptimeMs: 0 }
  const { Route } = await import('./settings')
  const view = renderNative(createElement(Route.options.component as FunctionComponent), { bridge })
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
    settings = defaultSettings
    online = false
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
    [{}, 'On', { launching: true, quickStart: true }],
    [{ quickStart: true }, 'Quick (test)', { launching: false, quickStart: false }],
    [{ launching: false }, 'Off', { launching: true, quickStart: false }],
    [{ launching: false, quickStart: true }, 'Off', { launching: true, quickStart: false }],
  ])('says how games start, and goes on to the next: %s', async (saved, name, next) => {
    settings = { ...defaultSettings, ...saved }
    const { row, fireEvent } = await open('ps5')
    expect(row('launching').text.endsWith(name)).toBe(true)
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

    it('is switched by what runs on the console, not by what is saved', async () => {
      const { press, switched } = await open_()
      expect(switched()).toBe(false)
      await press()
      expect(home.set.mock.calls).toEqual([[{ mode: 'stay', ownTitleId: 'X' }]])
      expect(toast.mock.lastCall?.[0].description).toContain('home.elf')
      expect(switched()).toBe(true)
      await press()
      expect(home.set.mock.lastCall).toEqual([{ mode: 'off', ownTitleId: 'X' }])
      expect(toast).toHaveBeenLastCalledWith('This app no longer opens by itself.')
      expect(switched()).toBe(false)
      expect(update).not.toHaveBeenCalled()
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
      expect(toast.mock.lastCall?.[0].title).toBe('It is off until you restart the console')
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
