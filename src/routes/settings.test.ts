import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, type FunctionComponent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings, type Settings } from '@/lib/settings'

const navigate = vi.fn(async () => {})
const toast = vi.fn()
const update = vi.fn<(patch: Partial<Settings>) => Promise<boolean>>()
let settings: Settings
let online = false
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ navigate }),
}))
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

  it('has every switch on a console with the 3D shelf', async () => {
    const { row } = await open('ps5')
    expect(row('onlineArt').props.disabled).not.toBe(true)
    expect(row('onlineArt').text).toContain('PlayStation is never contacted.')
    expect(row('cover-key').text).toContain('once “Look for artwork online” is on.')
    expect(row('lightBar').props.disabled).not.toBe(true)
  })

  it('dims artwork in the preview, where it is always on, and the light on the flat shelf', async () => {
    settings = { ...defaultSettings, cases3d: false }
    online = true
    const { row } = await open('host')
    expect(row('onlineArt').props.disabled).toBe(true)
    expect(row('onlineArt').text).toContain('Always on in this preview')
    expect(row('cover-key').text).toContain('logos are found.')
    expect(row('lightBar').props.disabled).toBe(true)
  })
})
