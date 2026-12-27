import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'

let over: Promise<void>
let starting = false
vi.mock('@prosperokit/native/client', () => ({ app: { exit: async () => {} } }))
const startGoesOn = vi.fn()
vi.mock('./safe-start', () => ({
  startIsOver: () => over,
  isStarting: () => starting,
  startGoesOn,
  startEnded: async () => {},
}))
const { readyToLeave, stay } = await import('./leave')
const { lookNow } = await import('./look-ups')

let client: QueryClient
const ready = vi.fn()
/** Something else that is being saved, by another page for example. */
const save = (saving: Promise<unknown>) =>
  void client
    .getMutationCache()
    .build(client, { mutationFn: () => saving })
    .execute(undefined)
    .catch(() => {})
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const never = () => new Promise<never>(() => {})

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  ready.mockClear()
  client = new QueryClient()
  over = Promise.resolve()
  starting = false
})

it('waits for the place, for every other change and for the marker of the start', async () => {
  const done: (() => void)[] = []
  const slow = () => new Promise<void>((resolve) => done.push(resolve))
  save(slow())
  over = slow()
  void readyToLeave(client, slow).then(ready)
  await wait(100)
  expect(done).toHaveLength(3)
  for (const finish of done) {
    expect(ready).not.toHaveBeenCalled()
    finish()
    await wait(100)
  }
  expect(ready).toHaveBeenCalledTimes(1)
})

it('waits longer for a change than for the place alone, but never for ever', async () => {
  void readyToLeave(client, never).then(ready)
  await wait(2900)
  expect(ready).not.toHaveBeenCalled()
  await wait(200)
  expect(ready).toHaveBeenCalledTimes(1)

  save(never())
  void readyToLeave(client, async () => {}).then(ready)
  await wait(11_900)
  expect(ready).toHaveBeenCalledTimes(1)
  await wait(200)
  expect(ready).toHaveBeenCalledTimes(2)
})

it('waits as long for the marker, which would look like a crash', async () => {
  starting = true
  over = never()
  void readyToLeave(client, async () => {}).then(ready)
  await wait(11_900)
  expect(ready).not.toHaveBeenCalled()
  await wait(200)
  expect(ready).toHaveBeenCalledTimes(1)
})

it('lets no look-up start, unless the app stays open after all', async () => {
  const look = vi.fn(async () => {})
  await readyToLeave(client, async () => {})
  void lookNow(client, look)
  await wait(100)
  expect(look).not.toHaveBeenCalled()
  stay(client)
  await wait(0)
  expect(look).toHaveBeenCalledTimes(1)
  expect(startGoesOn).toHaveBeenCalledTimes(1)
})

it('goes on when nothing can be saved', async () => {
  save(Promise.reject(new Error('disk full')))
  void readyToLeave(client, () => Promise.reject(new Error('disk full'))).then(ready)
  await wait(100)
  expect(ready).toHaveBeenCalledTimes(1)
})
