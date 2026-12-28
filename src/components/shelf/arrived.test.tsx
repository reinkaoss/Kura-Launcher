import { Text } from '@prosperokit/react'
import { act, renderNative } from '@prosperokit/testing'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useArrived } from './arrived'

function Probe({ what, reduced = false }: { what?: string; reduced?: boolean }) {
  return <Text testID="arrived">{useArrived(what, reduced) ? 'yes' : 'no'}</Text>
}
let view: ReturnType<typeof renderNative>
const says = () => view.find('arrived')?.text
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const show = (what?: string, reduced?: boolean) =>
  act(async () => view.rerender(<Probe what={what} reduced={reduced} />))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  view.unmount()
  vi.useRealTimers()
})

it('hides the text at once on a step, and shows it when the case has arrived', async () => {
  view = renderNative(<Probe what="one" />)
  expect(says()).toBe('no')
  await wait(240)
  expect(says()).toBe('yes')
  await show('two')
  expect(says(), 'at once').toBe('no')
  await wait(200)
  await show('three')
  await wait(200)
  expect(says(), 'the wait starts again with every step').toBe('no')
  await wait(40)
  expect(says()).toBe('yes')
  await show('two')
  expect(says(), 'and on the way back').toBe('no')
})

it('never hides it without movement', async () => {
  view = renderNative(<Probe what="one" reduced />)
  expect(says()).toBe('yes')
  await show('two', true)
  expect(says()).toBe('yes')
})
