import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const request = vi.fn()
vi.mock('./gate', () => ({ http: { request } }))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ handler: (fn: unknown) => fn }),
}))

const { LATEST, newestRelease } = await import('./update')
const answer = (status: number, body: unknown) => ({
  status,
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
})

beforeEach(() => {
  request.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

it('asks GitHub for the newest release, and nothing else', async () => {
  request.mockResolvedValue(answer(200, { tag_name: 'v0.0.2', body: 'notes' }))
  expect(await newestRelease()).toBe('0.0.2')
  expect(request).toHaveBeenCalledTimes(1)
  const [asked] = request.mock.calls[0] ?? []
  expect(asked.url).toBe(LATEST)
  expect(asked.url).toBe('https://api.github.com/repos/reinkaoss/Kura-Launcher/releases/latest')
  // Only a question: the gate lets nothing but a GET out to a website.
  expect(asked.method).toBeUndefined()
  expect(asked.body).toBeUndefined()
  // Says what is asking, which GitHub requires, and nothing about the console or its owner.
  expect(asked.headers).toEqual({
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ProsperoKit/1.0',
  })
  expect(asked.timeoutMs).toBeLessThanOrEqual(4000)
})

it.each([
  ['no release yet', () => answer(404, { message: 'Not Found' })],
  ['asked too often', () => answer(403, { message: 'rate limit' })],
  ['an error that names a tag', () => answer(403, { tag_name: 'v9.9.9' })],
  ['an answer that is not JSON', () => answer(200, '<html>')],
  ['no tag in it', () => answer(200, {})],
  ['a tag that is no version', () => answer(200, { tag_name: 'nightly' })],
  ['a tag that is not text', () => answer(200, { tag_name: 3 })],
])('knows of none with %s', async (_, given) => {
  request.mockResolvedValue(given())
  expect(await newestRelease()).toBeNull()
})

it('knows of none, without an error, while going online is off or GitHub does not answer', async () => {
  request.mockRejectedValue(new Error('gate: GET … is not allowed'))
  await expect(newestRelease()).resolves.toBeNull()
  request.mockRejectedValue(new Error('timed out'))
  await expect(newestRelease()).resolves.toBeNull()
})

it('gives up after four seconds in all, however long the request itself goes on', async () => {
  vi.useFakeTimers()
  // On the console each step of a request has the four seconds to itself.
  request.mockReturnValue(new Promise(() => {}))
  const known = vi.fn()
  void newestRelease().then(known)
  await vi.advanceTimersByTimeAsync(3900)
  expect(known).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  expect(known.mock.calls).toEqual([[null]])
})

it('leaves no timer behind once GitHub has answered', async () => {
  vi.useFakeTimers()
  request.mockResolvedValue(answer(200, { tag_name: 'v0.0.2' }))
  expect(await newestRelease()).toBe('0.0.2')
  expect(vi.getTimerCount()).toBe(0)
})
