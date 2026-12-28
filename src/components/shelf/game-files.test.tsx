import type { NativeHandle } from '@prosperokit/react'
import { act, renderNative } from '@prosperokit/testing'
import { createRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'

const listGameFolder = vi.fn()
const cue = vi.fn()
vi.mock('@/server/game-files', () => ({ listGameFolder }))
vi.mock('@/lib/sounds', () => ({ cue }))
const { GameFiles } = await import('./game-files')

const game = (path?: string) => ({ id: 'PPSA00010', title: 'Game', system: 'ps5', path }) as Game
const page = (path?: string) => (
  <GameFiles game={game(path)} close={() => {}} anchor={createRef<NativeHandle>()} />
)
let view: ReturnType<typeof renderNative>
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(50)))
const show = async (path?: string) => {
  view = renderNative(page(path))
  await settle()
}
const key = async (button: string, phase: 'down' | 'up') => {
  const browser = view.find('file-browser')
  if (!browser) throw new Error('The files are not shown.')
  await act(async () => void view.fireEvent(browser.id, 'key', { button, phase }))
}
/** Everything that is written on the screen. */
const written = () => view.findAll('rawtext').map((n) => n.text)
const heard = () => cue.mock.calls.splice(0).flat()

beforeEach(() => {
  vi.useFakeTimers()
  listGameFolder.mockReset()
  cue.mockReset()
})
afterEach(() => {
  view.unmount()
  vi.useRealTimers()
})

it('sounds the end of the list once while a direction is held', async () => {
  const entries = ['a', 'b', 'c'].map((name) => ({ name, kind: 'file' }))
  listGameFolder.mockResolvedValue({ entries })
  await show('/data/homebrew/PPSA00010')
  for (let i = 0; i < 9; i++) await key('down', 'down')
  await key('down', 'up')
  expect(heard()).toEqual(['move', 'move'])
  await key('down', 'down')
  expect(heard(), 'pressed anew').toEqual(['edge'])
})

it('lists the folder as soon as the console has said where it is', async () => {
  listGameFolder.mockResolvedValue({ entries: [{ name: 'eboot.bin', kind: 'file' }] })
  await show()
  expect(written()).toContain('No location was provided for this title.')
  view.rerender(page('/data/homebrew/PPSA00010'))
  await settle()
  expect(written()).toContain('eboot.bin')
})

it('shows all of a long path when its folder cannot be read', async () => {
  let answer: (page: null) => void = () => {}
  listGameFolder.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const start = `/mnt/ext0/homebrew/${'a'.repeat(35)}`
  await show(`${start}${'b'.repeat(80)}`)
  await key('right', 'down')
  await key('right', 'up')
  await act(async () => answer(null))
  await settle()
  expect(written()).toContain(start)
  expect(written().join()).toContain('could not be read')
})
