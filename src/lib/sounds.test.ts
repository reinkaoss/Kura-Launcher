import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sound = {
  set: vi.fn(async (_: unknown) => {}),
  play: vi.fn(async (_: { name: string }) => {}),
  music: vi.fn(async (_: { titleId: string | null }) => {}),
  state: vi.fn(async () => ({ effects: 'ready' })),
}
const pad = { state: vi.fn(async () => ({ intercepted: false })) }
vi.mock('@prosperokit/native/client', () => ({ custom: { sound }, pad }))

const framework = globalThis as unknown as {
  __pk_dispatch?: (id: number, type: string, payload?: unknown) => void
}
const heard = () => sound.play.mock.calls.map(([{ name }]) => name)
const asked = () => sound.music.mock.calls.map(([{ titleId }]) => titleId)
let sounds: typeof import('./sounds')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.resetModules()
  sounds = await import('./sounds')
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the sounds of the interface', () => {
  const passed = vi.fn()
  const event = (type: string, payload?: unknown) => framework.__pk_dispatch?.(1, type, payload)
  const press = (button: string) => event('key', { button, phase: 'down' })

  beforeEach(async () => {
    passed.mockClear()
    framework.__pk_dispatch = passed
    sounds.listenForCues()
    await sounds.setSounds({ effects: true, music: true })
  })

  it('come with a focus that a direction has moved, each time', () => {
    for (let i = 0; i < 2; i++) {
      press('right')
      event('blur')
      event('focus')
      vi.advanceTimersByTime(80)
    }
    expect(heard()).toEqual(['move', 'move'])
  })

  it('do not come with a focus that the app has set itself', () => {
    event('focus')
    press('l1')
    event('focus')
    press('right')
    vi.advanceTimersByTime(300)
    event('focus')
    press('down')
    event('press')
    event('focus')
    expect(heard()).toEqual(['enter'])
  })

  it('come once for each move, whoever reports it', () => {
    press('down')
    sounds.cue('move')
    event('focus')
    expect(heard()).toEqual(['move'])
  })

  it('go on when the clock is set back', () => {
    event('press')
    vi.setSystemTime(Date.now() - 3_600_000)
    event('back')
    press('up')
    vi.advanceTimersByTime(50)
    event('focus')
    expect(heard()).toEqual(['enter', 'back', 'move'])
  })

  it('come with a press and with Back, and everything is passed on', () => {
    event('press')
    // What the press opens may ask for a sound of its own.
    sounds.cue('menu')
    vi.advanceTimersByTime(100)
    event('back')
    event('key', undefined)
    expect(heard()).toEqual(['enter', 'back'])
    expect(passed.mock.calls).toEqual([
      [1, 'press', undefined],
      [1, 'back', undefined],
      [1, 'key', undefined],
    ])
  })

  it('are not asked for when everything is switched off', async () => {
    await sounds.setSounds()
    sound.set.mockClear()
    event('press')
    await sounds.setSounds()
    expect(heard()).toEqual([])
    expect(sound.set, 'nor is the native code used').not.toHaveBeenCalled()
  })

  it('stop when the native code refuses', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    sound.set.mockRejectedValueOnce(new Error('there is no mixer'))
    await sounds.setSounds({ effects: true, music: true })
    event('press')
    expect(heard()).toEqual([])
  })
})

let show = (_: string | undefined) => {}
let close = () => {}
function Screen() {
  const [titleId, set] = useState<string | undefined>('PPSA00001')
  show = (next) => act(() => set(next))
  sounds.useMusic(titleId)
  return null
}

describe('the music of a game', () => {
  const open = (platform = 'ps5') => {
    const bridge = installMockBridge()
    bridge.syncResults['app.info'] = { platform, titleId: 'X', version: '1', uptimeMs: 0 }
    close = renderNative(createElement(Screen), { bridge }).unmount
  }
  const rest = () => act(() => vi.advanceTimersByTimeAsync(1000))
  afterEach(() => close())

  it('starts when that has been in focus for a while, and fades when it no longer is', async () => {
    await sounds.setSounds({ effects: false, music: true })
    open()
    await act(() => vi.advanceTimersByTimeAsync(500))
    show('PPSA00002')
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(asked().filter(Boolean)).toEqual([])
    await rest()
    show(undefined)
    expect(asked().slice(-2)).toEqual(['PPSA00002', null])
    await rest()
    expect(asked().at(-1)).toBeNull()
  })

  it('starts late when the sounds were not ready before', async () => {
    open()
    await rest()
    expect(asked()).toEqual([])
    await sounds.setSounds({ effects: true, music: true })
    expect(asked()).toEqual(['PPSA00001'])
  })

  it('is silent while the home screen is in front, until a button is pressed here', async () => {
    framework.__pk_dispatch = () => {}
    sounds.listenForCues()
    await sounds.setSounds({ effects: true, music: true })
    open()
    await rest()
    // The console only says so now and then.
    pad.state.mockResolvedValueOnce({ intercepted: true })
    await rest()
    await rest()
    expect(asked()).toEqual(['PPSA00001', null])
    // Neither the button that is let go of nor another game in focus is a sign of anyone.
    framework.__pk_dispatch?.(1, 'key', { button: 'cross', phase: 'up' })
    show('PPSA00002')
    await rest()
    expect(asked().filter(Boolean)).toEqual(['PPSA00001'])
    framework.__pk_dispatch?.(1, 'key', { button: 'right', phase: 'down' })
    await rest()
    expect(asked().filter(Boolean)).toEqual(['PPSA00001', 'PPSA00002'])
    pad.state.mockRejectedValueOnce(new Error('no controller'))
    await rest()
    expect(asked().at(-1)).toBe('PPSA00002')
  })

  it.each([
    ['ps5', 20],
    ['host', 2],
  ])('looks for that so many times a second: %s, %i', async (platform, times) => {
    await sounds.setSounds({ effects: true, music: true })
    open(platform)
    await rest()
    pad.state.mockClear()
    await rest()
    expect(pad.state).toHaveBeenCalledTimes(times)
  })

  it('ends with the page', async () => {
    await sounds.setSounds({ effects: true, music: true })
    open()
    await rest()
    close()
    expect(asked().slice(-2)).toEqual(['PPSA00001', null])
  })
})

describe('soundsRead', () => {
  it('waits for as long as they are being read', async () => {
    sound.state.mockResolvedValueOnce({ effects: 'loading' })
    const done = vi.fn()
    void sounds.soundsRead().then(done)
    await vi.advanceTimersByTimeAsync(250)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toHaveBeenCalled()
  })

  it('does not wait for native code that does not answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    sound.state.mockRejectedValueOnce(new Error('unknown function'))
    const done = vi.fn()
    void sounds.soundsRead().then(done)
    await vi.advanceTimersByTimeAsync(250)
    expect(done).toHaveBeenCalled()
    expect(warn.mock.calls[0]?.[1], 'and the log says why').toContain('unknown function')
    warn.mockRestore()
  })
})

/** The toolkit has beeps of its own, which are nothing like those of the console. */
it('makes no sound but those of the console', () => {
  expect(readFileSync('prosperokit.config.ts', 'utf8')).toMatch(/uiSounds: false/)
  const noisy = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))
    .filter((name) => /playBuiltin|\baudio\b/.test(readFileSync(join('src', name), 'utf8')))
  expect(noisy).toEqual([])
})
