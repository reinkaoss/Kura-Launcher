import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defaultSettings, type Settings } from '@/lib/settings'

const update = vi.fn<(patch: Partial<Settings>) => Promise<boolean>>(async () => true)
const setSounds = vi.fn(async () => {})
const toast = vi.fn()
let shelf: { settings: Settings; ready: boolean }
let allowed: boolean
let wanted: boolean | undefined
let onUnsafe = (_: 'crashed' | 'held') => {}
vi.mock('@/lib/library', () => ({ useSettings: () => ({ ...shelf, update }) }))
vi.mock('@/lib/sounds', () => ({ setSounds }))
vi.mock('@/components/ui/toast', () => ({ toast }))
vi.mock('@/lib/safe-start', () => ({
  useSafeSound: (use: boolean | undefined, unsafe: typeof onUnsafe) => {
    wanted = use
    onUnsafe = unsafe
    return allowed
  },
}))

let close = () => {}
async function open() {
  const { Sounds } = await import('./sounds')
  close = renderNative(createElement(Sounds), { bridge: installMockBridge() }).unmount
}
beforeEach(() => {
  vi.clearAllMocks()
  allowed = true
  shelf = { ready: true, settings: { ...defaultSettings, effects: true, music: false } }
})
afterEach(() => close())

it('turns on what is switched on, once that is allowed', async () => {
  await open()
  expect(wanted).toBe(true)
  expect(setSounds.mock.calls).toEqual([[{ effects: true, music: false }]])
})

it('uses none of the native code while it is not allowed', async () => {
  allowed = false
  await open()
  expect(setSounds.mock.calls).toEqual([[undefined]])
})

it('wants nothing before the settings are read, or when both are switched off', async () => {
  shelf.ready = false
  await open()
  expect(wanted).toBeUndefined()
  close()
  shelf = { ready: true, settings: { ...defaultSettings, effects: false, music: false } }
  await open()
  expect(wanted).toBe(false)
})

it.each(['crashed', 'held'] as const)('switches everything native off: %s', async (why) => {
  await open()
  act(() => onUnsafe(why))
  expect(update.mock.calls).toEqual([[{ cases3d: false, effects: false, music: false }]])
  expect(toast).toHaveBeenCalledTimes(1)
})
