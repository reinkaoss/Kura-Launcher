import { describe, expect, it, vi } from 'vitest'
import type { Game } from './games'
import { Stage, toShelf } from './stage'

type Shelf = ConstructorParameters<typeof Stage>[0]

describe('stage', () => {
  it('shows pictures until nothing moves, with one loop at a time', async () => {
    let frames = 0
    let looping = 0
    const present = vi.fn(async () => {
      looping++
      expect(looping).toBe(1)
      await Promise.resolve()
      looping--
      return { moving: ++frames % 5 !== 0 }
    })
    const focus = vi.fn(async () => {})
    const stage = new Stage({ present, focus } as unknown as Shelf)
    const settled = async () => {
      let seen = -1
      while (seen !== frames) {
        seen = frames
        await new Promise((done) => setTimeout(done, 5))
      }
      return seen
    }
    stage.do('focus', { index: 1 })
    stage.do('focus', { index: 2 })
    const first = await settled()
    expect(first).toBeGreaterThanOrEqual(5)
    expect(first % 5, 'stops at rest').toBe(0)
    stage.do('focus', { index: 3 })
    expect(await settled()).toBe(first + 5)
    expect(focus).toHaveBeenLastCalledWith({ index: 3 })
  })

  it('tells when games have been drawn for the first time', async () => {
    let frames = 0
    const stage = new Stage({
      present: async () => ({ moving: ++frames < 4 }),
      motion: async () => {},
      show: async () => {},
    } as unknown as Shelf)
    const drawn = vi.fn()
    void stage.drawn.then(drawn)
    const wait = () => new Promise((done) => setTimeout(done, 10))
    stage.do('motion', { reduced: true })
    stage.do('show', { games: [], focus: 0 })
    await wait()
    expect([frames >= 4, drawn.mock.calls.length], 'an empty shelf proves nothing').toEqual([
      true,
      0,
    ])
    stage.do('show', { games: [{ id: 'a' }] as never, focus: 0 })
    await wait()
    expect(drawn).toHaveBeenCalledTimes(1)
  })

  it('does not take a picture for proof that was asked for before the games were there', async () => {
    // The light flows over an empty shelf, so there is always one on its way.
    const asked: (() => void)[] = []
    const stage = new Stage({
      present: () =>
        new Promise((done) => {
          asked.push(() => done({ moving: false, flowing: true } as never))
        }),
      behind: async () => {},
      show: async () => {},
    } as unknown as Shelf)
    const drawn = vi.fn()
    void stage.drawn.then(drawn)
    const wait = () => new Promise((done) => setTimeout(done, 5))
    stage.do('behind', { pictures: false, flow: true })
    stage.do('show', { games: [{ id: 'a' }] as never, focus: 0 })
    asked.shift()?.()
    await wait()
    expect(drawn, 'that one still showed the empty shelf').not.toHaveBeenCalled()
    asked.shift()?.()
    await wait()
    expect(drawn).toHaveBeenCalledTimes(1)
  })

  it('goes on for as long as the light flows, which is no reason to wait', async () => {
    let [frames, flowing] = [0, true]
    const stage = new Stage({
      present: async () => {
        await new Promise((done) => setTimeout(done, 1))
        return { moving: ++frames < 4, flowing }
      },
      show: async () => {},
      behind: async () => {},
    } as unknown as Shelf)
    stage.do('show', { games: [{ id: 'a' }] as never, focus: 0 })
    await stage.drawn
    const before = frames
    await vi.waitFor(() => expect(frames).toBeGreaterThan(before + 5))
    flowing = false
    await new Promise((done) => setTimeout(done, 10))
    const after = frames
    await new Promise((done) => setTimeout(done, 10))
    expect(frames, 'at rest').toBe(after)
  })

  it('gives the shelf up when it stops drawing, stops answering or throws', async () => {
    const focus = vi.fn(async () => {})

    const stalled = new Stage({
      present: async () => ({ moving: true, stalled: true }),
      focus,
    } as unknown as Shelf)
    const told = vi.fn()
    stalled.subscribe(told)
    stalled.do('focus', { index: 1 })
    await vi.waitFor(() => expect(stalled.failed).toBe('stopped drawing'))
    await stalled.drawn
    expect(told).toHaveBeenCalledTimes(1)
    stalled.do('focus', { index: 2 })
    expect(focus, 'left alone from then on').toHaveBeenCalledTimes(1)

    const silent = new Stage(
      { present: () => new Promise(() => {}), focus } as unknown as Shelf,
      10,
    )
    silent.do('focus', { index: 1 })
    await vi.waitFor(() => expect(silent.failed).toBe('stopped answering'))

    const broken = new Stage(
      { start: async () => Promise.reject(new Error('no memory')) } as unknown as Shelf,
      10,
    )
    await expect(broken.start()).rejects.toThrow('no memory')
    expect(broken.failed).toBe('did not start')
    await broken.drawn
  })
})

describe('toShelf', () => {
  const game = { id: 'a', title: 'A', system: 'ps5', cover: 'data://covers/ps5-a.jpg' } as Game
  const logos = { ps5: 'data://logos/ps5.png', ps4: null }

  it('has the logos of the console and of the game, also for the spine of a scanned box', () => {
    expect(toShelf(game, logos).logo).toBe('data://logos/ps5.png')
    expect(toShelf({ ...game, cover: undefined }, logos).logo).toBe('data://logos/ps5.png')
    const scan = { ...game, cover: 'data://covers/ps5-a--box.jpg', logo: 'data://logos/a.png' }
    expect(toShelf(scan, logos)).toMatchObject({
      logo: 'data://logos/ps5.png',
      wordmark: 'data://logos/a.png',
    })
    expect(toShelf({ ...game, system: 'ps4' }, logos).logo).toBeUndefined()
  })

  it('tells a picture from a scan, which may have the same shape', () => {
    expect(toShelf(game).art).toBe(true)
    expect(toShelf({ ...game, cover: 'data://covers/ps5-a--box.jpg' }).art).toBe(false)
  })
})
