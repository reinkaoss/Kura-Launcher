import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = {
  beginStart: vi.fn<() => Promise<{ crashed: boolean }>>(),
  endStart: vi.fn<() => Promise<void>>(),
}
vi.mock('@/server/start', () => server)

const crashed = vi.fn()
let allowed: boolean
let starting: boolean
let close = () => {}
let hooks: typeof import('./safe-start')

function Screen() {
  allowed = hooks.useSafeStart(true, crashed)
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

  it('goes on when the marker cannot be kept', async () => {
    server.beginStart.mockImplementation(() => Promise.reject(new Error('storage')))
    await open()
    await wait()
    expect([allowed, starting]).toEqual([true, false])
  })

  it('leaves no marker in the preview, which is closed all the time', async () => {
    await open('host')
    await wait()
    expect([allowed, starting]).toEqual([true, false])
    expect(server.beginStart).not.toHaveBeenCalled()
  })
})
