import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = {
  beginStart: vi.fn<() => Promise<{ crashed: boolean }>>(),
  endStart: vi.fn<() => Promise<void>>(),
}
let drawn = () => {}
const stage = { fail: vi.fn(), drawn: Promise.resolve(), hasGames: false }
const L2 = 0x100
const none = { buttons: 0, connected: true, intercepted: false }
const pad = { state: vi.fn<() => Promise<typeof none>>() }
vi.mock('@/server/start', () => server)
const soundsRead = vi.fn<() => Promise<void>>()
vi.mock('./stage', () => ({ stage }))
vi.mock('./sounds', () => ({ soundsRead }))
vi.mock('@prosperokit/native/client', () => ({ pad }))

const crashed = vi.fn()
let allowed: boolean
let late: boolean
let starting: boolean
let close = () => {}
let hooks: typeof import('./safe-start')

let use: 'shelf' | 'pictures' | false | null | undefined = 'shelf'
let sound: boolean | undefined
let audible: boolean
let again = () => {}

function Screen() {
  const [, draw] = useState(0)
  again = () => draw((n) => n + 1)
  ;({ allowed, late } = hooks.useSafeStart(use, crashed))
  audible = hooks.useSafeSound(sound, crashed)
  starting = hooks.useStarting()
  return null
}

/** Opens the app anew on this platform. */
async function open(platform: 'ps5' | 'host' = 'ps5') {
  vi.resetModules()
  hooks = await import('./safe-start')
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform, titleId: 'X', version: '1', uptimeMs: 0 }
  close = renderNative(createElement(Screen), { bridge }).unmount
}
const wait = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('useSafeStart', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    use = 'shelf'
    sound = undefined
    soundsRead.mockImplementation(async () => {})
    stage.drawn = Promise.resolve()
    stage.hasGames = false
    pad.state.mockImplementation(async () => none)
    server.beginStart.mockImplementation(async () => ({ crashed: false }))
    server.endStart.mockImplementation(async () => {})
  })
  afterEach(() => {
    close()
    vi.useRealTimers()
  })

  it('holds back what is slow until the marker is gone again', async () => {
    let gone = () => {}
    server.endStart.mockImplementation(() => new Promise((done) => (gone = done)))
    await open()
    await wait()
    expect([allowed, starting]).toEqual([true, true])
    await wait(2000)
    expect(server.endStart).toHaveBeenCalledTimes(1)
    expect(starting).toBe(true)
    gone()
    await wait()
    expect(starting).toBe(false)
  })

  it('keeps the marker until the games have been drawn, however long that takes', async () => {
    stage.drawn = new Promise((done) => (drawn = done))
    await open()
    await wait(5000)
    expect(server.endStart).not.toHaveBeenCalled()
    drawn()
    await wait(1900)
    expect(server.endStart).not.toHaveBeenCalled()
    await wait(200)
    expect([server.endStart.mock.calls.length, starting]).toEqual([1, false])
  })

  it('does not wait for ever for a shelf with nothing on it', async () => {
    stage.drawn = new Promise(() => {})
    await open()
    await wait(10_100)
    expect([server.endStart.mock.calls.length, starting]).toEqual([1, false])
  })

  it('waits longer for games that take long to draw', async () => {
    stage.drawn = new Promise(() => {})
    await open()
    stage.hasGames = true
    await wait(31_000)
    expect(server.endStart).not.toHaveBeenCalled()
    await wait(1100)
    expect(server.endStart).toHaveBeenCalledTimes(1)
  })

  it('does not start 3D while L2 is held, and only looks at that once', async () => {
    pad.state.mockImplementation(async () => ({ ...none, buttons: L2 | 0x4000 }))
    await open()
    await wait()
    expect(crashed).toHaveBeenCalledWith('held')
    expect(server.beginStart).not.toHaveBeenCalled()
    expect(server.endStart, 'an old marker goes too').toHaveBeenCalledTimes(1)
    expect([allowed, starting]).toEqual([false, false])
    // Turned on again in Settings, by hand.
    use = 'pictures'
    act(again)
    await wait()
    expect([allowed, crashed.mock.calls.length]).toEqual([true, 1])
  })

  it('has the shelf wait for the first game, however late, and guards that', async () => {
    use = false
    await open()
    await wait(25_000)
    expect(server.beginStart).not.toHaveBeenCalled()
    expect([allowed, late, starting]).toEqual([false, false, false])
    await hooks.startMarked()
    stage.hasGames = true
    stage.drawn = new Promise((done) => setTimeout(done, 3000))
    use = 'shelf'
    act(again)
    await wait()
    expect(server.beginStart).toHaveBeenCalledTimes(1)
    expect(allowed).toBe(true)
    await wait(4900)
    expect(server.endStart).not.toHaveBeenCalled()
    await wait(200)
    expect(server.endStart).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['held as the app opened, before there was a game', L2, 0, 1],
    ['not held before there was one', 0, L2, 0],
  ])('L2 is %s', async (_, before, after, times) => {
    pad.state.mockImplementation(async () => ({ ...none, buttons: before }))
    use = false
    await open()
    await wait()
    pad.state.mockImplementation(async () => ({ ...none, buttons: after }))
    use = 'shelf'
    act(again)
    await wait()
    expect(crashed).toHaveBeenCalledTimes(times)
  })

  it.each([
    ['the menus of the console have it', { ...none, intercepted: true }],
    ['it has not connected', { ...none, connected: false }],
  ])('looks again when the controller tells nothing, because %s', async (_, nothing) => {
    const answers = [nothing, nothing]
    pad.state.mockImplementation(async () => answers.shift() ?? { ...none, buttons: L2 })
    await open()
    await wait(100)
    expect(crashed).toHaveBeenCalledWith('held')
  })

  it('waits a moment for a controller that is late', async () => {
    const answers = [
      { ...none, connected: false },
      { ...none, connected: false },
      { ...none, buttons: L2 },
    ]
    pad.state.mockImplementation(async () => answers.shift() ?? none)
    await open()
    await wait()
    expect([allowed, crashed.mock.calls.length], 'nothing is started before that').toEqual([
      false,
      0,
    ])
    await wait(100)
    expect(crashed).toHaveBeenCalledWith('held')
    expect(server.beginStart).not.toHaveBeenCalled()
  })

  it('goes on without a controller after a second', async () => {
    pad.state.mockImplementation(async () => ({ ...none, connected: false }))
    await open()
    await wait(900)
    expect(allowed).toBe(false)
    await wait(100)
    expect(allowed).toBe(true)
    expect(crashed).not.toHaveBeenCalled()
  })

  it('starts as ever when the controller cannot be read', async () => {
    pad.state.mockImplementation(() => Promise.reject(new Error('no controller')))
    await open()
    await wait()
    expect(allowed).toBe(true)
  })

  it('takes the marker away before a game is started, but never holds that up', async () => {
    let answer = (_: { crashed: boolean }) => {}
    server.beginStart.mockImplementation(() => new Promise((done) => (answer = done)))
    await open()
    await wait()
    const over = vi.fn()
    void hooks.startIsOver().then(over)
    await wait(100)
    expect(over, 'the marker is being written').not.toHaveBeenCalled()
    answer({ crashed: false })
    await wait()
    expect([over.mock.calls.length, server.endStart.mock.calls.length]).toEqual([1, 1])

    void hooks.startIsOver().then(over)
    await wait(0)
    expect(over, 'with no marker there is nothing to wait for').toHaveBeenCalledTimes(2)
  })

  it('does not hold up a game when the storage is full', async () => {
    server.endStart.mockImplementation(() => Promise.reject(new Error('storage')))
    await open()
    await wait()
    const over = vi.fn()
    void hooks.startIsOver().then(over)
    await wait(0)
    expect(over).toHaveBeenCalledTimes(1)
  })

  it('does not start 3D after a crash, and goes on with the rest', async () => {
    server.beginStart.mockImplementation(async () => ({ crashed: true }))
    await open()
    await wait()
    expect(crashed.mock.calls).toEqual([['crashed']])
    expect([allowed, starting]).toEqual([false, false])
  })

  it('starts no 3D without the marker, and lets everything else go on', async () => {
    server.beginStart.mockImplementation(() => Promise.reject(new Error('storage')))
    await open()
    await wait()
    expect(stage.fail).toHaveBeenCalledWith('could not be started safely')
    expect(starting).toBe(false)

    close()
    stage.fail.mockClear()
    let answer = (_: { crashed: boolean }) => {}
    server.beginStart.mockImplementation(() => new Promise((done) => (answer = done)))
    await open()
    await wait(20_000)
    expect(stage.fail, 'it may only be waiting for its turn').not.toHaveBeenCalled()
    expect([allowed, late]).toEqual([false, true])
    answer({ crashed: false })
    await wait()
    expect([allowed, late]).toEqual([true, false])
  })

  it('writes no other marker while the app is closing, unless it stays open', async () => {
    let gone = () => {}
    server.endStart.mockImplementation(() => new Promise((done) => (gone = done)))
    use = 'pictures'
    await open()
    hooks.pictureRead()
    await wait(2100)
    expect(server.endStart).toHaveBeenCalledTimes(1)
    use = 'shelf'
    act(again)
    await wait(1100)
    expect([allowed, late], 'the flat shelf, meanwhile').toEqual([false, true])
    const over = vi.fn()
    void hooks.startIsOver().then(over)
    await wait()
    expect(over).not.toHaveBeenCalled()
    gone()
    await wait()
    expect(over).toHaveBeenCalledTimes(1)
    expect([server.beginStart.mock.calls.length, allowed]).toEqual([1, false])
    act(hooks.startGoesOn)
    await wait()
    expect([server.beginStart.mock.calls.length, allowed]).toEqual([2, true])
  })

  it('lets pictures be read while the marker of a start that went well is taken away', async () => {
    server.endStart.mockImplementation(() => new Promise(() => {}))
    await open()
    await wait(2100)
    expect(server.endStart).toHaveBeenCalledTimes(1)
    const marked = vi.fn()
    void hooks.startMarked().then(marked)
    await wait()
    expect(marked).toHaveBeenCalledTimes(1)
  })

  it('tells when the marker is there, and when it is gone', async () => {
    let answer = (_: { crashed: boolean }) => {}
    server.beginStart.mockImplementation(() => new Promise((done) => (answer = done)))
    await open()
    const told: string[] = []
    void hooks.startMarked().then(() => told.push('marked'))
    void hooks.startProven().then(() => told.push('proven'))
    await wait(1000)
    expect(told).toEqual([])
    answer({ crashed: false })
    await wait()
    expect(told).toEqual(['marked'])
    await wait(2000)
    expect(told).toEqual(['marked', 'proven'])
  })

  it('starts the shelf at once under the marker of a tab that opened without it', async () => {
    use = 'pictures'
    stage.drawn = new Promise((done) => (drawn = done))
    await open()
    await wait()
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 1])
    use = 'shelf'
    act(again)
    await wait()
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 1])
    await wait(5000)
    expect(server.endStart, 'the shelf has not drawn yet').not.toHaveBeenCalled()
    drawn()
    await wait(2100)
    expect([server.endStart.mock.calls.length, starting]).toEqual([1, false])
    // The shelf looks at pictures too.
    use = 'pictures'
    act(again)
    await wait()
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 1])
  })

  it('guards the shelf anew when it was left before it had drawn', async () => {
    stage.drawn = new Promise((done) => (drawn = done))
    await open()
    await wait()
    use = null
    act(again)
    await wait(2100)
    expect([server.endStart.mock.calls.length, starting]).toEqual([1, false])
    use = 'shelf'
    act(again)
    await wait()
    expect([allowed, starting, server.beginStart.mock.calls.length]).toEqual([true, true, 2])
  })

  it('lets nothing be asked before it is known whether 3D is wanted', async () => {
    use = undefined
    await open()
    const marked = vi.fn()
    void hooks.startMarked().then(marked)
    await wait(1000)
    expect(marked).not.toHaveBeenCalled()
    use = null
    act(again)
    await wait()
    expect(marked).toHaveBeenCalledTimes(1)
    expect(server.beginStart).not.toHaveBeenCalled()

    close()
    use = undefined
    await open()
    void hooks.startMarked().then(marked)
    await wait(3000)
    expect(marked, 'but not for ever').toHaveBeenCalledTimes(2)
  })

  it('makes what is on the page wait for a marker that the page asks for a moment later', async () => {
    use = null
    await open()
    await wait()
    let answer = (_: { crashed: boolean }) => {}
    server.beginStart.mockImplementation(() => new Promise((done) => (answer = done)))
    const marked = vi.fn()
    void hooks.startMarked().then(marked)
    use = 'shelf'
    act(again)
    await wait(1000)
    expect(marked).not.toHaveBeenCalled()
    answer({ crashed: false })
    await wait()
    expect(marked).toHaveBeenCalledTimes(1)
  })

  it('says so when the marker takes long', async () => {
    let answer = (_: { crashed: boolean }) => {}
    server.beginStart.mockImplementation(() => new Promise((done) => (answer = done)))
    await open()
    await wait(900)
    expect([allowed, late]).toEqual([false, false])
    await wait(200)
    expect([allowed, late]).toEqual([false, true])
    answer({ crashed: false })
    await wait()
    expect([allowed, late]).toEqual([true, false])
  })

  it('starts sounds under the same marker, and keeps it until they were read', async () => {
    sound = true
    let read = () => {}
    soundsRead.mockImplementation(() => new Promise((done) => (read = done)))
    await open()
    await wait()
    expect([allowed, audible, server.beginStart.mock.calls.length]).toEqual([true, true, 1])
    await wait(5000)
    expect(server.endStart).not.toHaveBeenCalled()
    read()
    await wait(2100)
    expect([server.endStart.mock.calls.length, starting]).toEqual([1, false])
  })

  it.each(['held', 'crashed'])('starts neither 3D nor sounds: %s', async (why) => {
    if (why === 'held') pad.state.mockImplementation(async () => ({ ...none, buttons: L2 }))
    else server.beginStart.mockImplementationOnce(async () => ({ crashed: true }))
    // As the app does it: everything is switched off.
    crashed.mockImplementationOnce(() => {
      use = null
      sound = false
      again()
    })
    sound = true
    await open()
    await wait()
    await wait(3000)
    expect([allowed, audible, starting]).toEqual([false, false, false])
    expect(crashed.mock.calls).toEqual([[why]])
    expect(server.beginStart).toHaveBeenCalledTimes(why === 'held' ? 0 : 1)
  })

  it('leaves the shelf alone when no marker can be left for sounds', async () => {
    use = null
    sound = true
    server.beginStart.mockRejectedValue(new Error('no space left'))
    await open()
    await wait()
    expect([audible, server.beginStart.mock.calls.length]).toEqual([false, 1])
    expect(stage.fail).not.toHaveBeenCalled()
    use = 'shelf'
    act(() => again())
    await wait()
    expect(stage.fail).toHaveBeenCalledTimes(1)
  })

  it('has pictures wait for a marker of their own, whatever sounds have proved', async () => {
    use = undefined
    sound = true
    server.endStart.mockImplementation(() => new Promise(() => {}))
    await open()
    await wait(2100)
    expect(server.endStart, 'the sounds went well').toHaveBeenCalledTimes(1)
    use = 'pictures'
    act(again)
    const marked = vi.fn()
    void hooks.startMarked().then(marked)
    await wait(1000)
    expect([marked.mock.calls.length, allowed]).toEqual([0, false])
  })

  it('knows seconds later that L2 was held at opening, also where neither 3D nor sounds are wanted', async () => {
    pad.state.mockImplementation(async () => ({ ...none, buttons: L2 }))
    use = null
    sound = false
    await open()
    await wait(1000)
    // Let go long before the program for the home screen is thought of.
    pad.state.mockImplementation(async () => none)
    await wait(4000)
    expect(await hooks.heldAtStart()).toBe(true)
  })

  it('leaves no marker in the preview, which is closed all the time', async () => {
    await open('host')
    await wait()
    expect([allowed, starting]).toEqual([true, false])
    expect(server.beginStart).not.toHaveBeenCalled()
  })
})
