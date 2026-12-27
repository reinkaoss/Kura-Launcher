import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = {
  beginStart: vi.fn<() => Promise<{ crashed: boolean }>>(),
  endStart: vi.fn<() => Promise<void>>(),
}
const stage = { fail: vi.fn() }
vi.mock('@/server/start', () => server)
vi.mock('./stage', () => ({ stage }))

const crashed = vi.fn()
let allowed: boolean
let starting: boolean
let close = () => {}
let hooks: typeof import('./safe-start')

let use: 'shelf' | 'pictures' = 'shelf'
let again = () => {}

function Screen() {
  const [, draw] = useState(0)
  again = () => draw((n) => n + 1)
  allowed = hooks.useSafeStart(use, crashed)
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

  it('does not start 3D after a crash, and goes on with the rest', async () => {
    server.beginStart.mockImplementation(async () => ({ crashed: true }))
    await open()
    await wait()
    expect(crashed).toHaveBeenCalledTimes(1)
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
    server.beginStart.mockImplementation(() => new Promise(() => {}))
    await open()
    await wait(2900)
    expect(stage.fail).not.toHaveBeenCalled()
    await wait(200)
    expect(stage.fail).toHaveBeenCalledTimes(1)
    expect(allowed).toBe(false)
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

  it('guards a tab that opens without the shelf, and then the shelf by itself', async () => {
    use = 'pictures'
    await open()
    await wait()
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 1])
    // The marker of the one must not be taken for a crash of the other.
    use = 'shelf'
    act(again)
    await wait(1000)
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([false, 1])
    await wait(1100)
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 2])
    await wait(2100)
    expect([server.endStart.mock.calls.length, starting]).toEqual([2, false])
    // The shelf looks at pictures too.
    use = 'pictures'
    act(again)
    await wait()
    expect([allowed, server.beginStart.mock.calls.length]).toEqual([true, 2])
  })

  it('leaves no marker in the preview, which is closed all the time', async () => {
    await open('host')
    await wait()
    expect([allowed, starting]).toEqual([true, false])
    expect(server.beginStart).not.toHaveBeenCalled()
  })
})
