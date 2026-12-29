import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { Orbit } from './orbit'

vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings: {} }),
  useSystemLogo: () => undefined,
}))
beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const tabs = [0, 1].map((tab) =>
  Array.from({ length: 20 }, (_, i) => ({
    id: `${tab}-${i}`,
    title: `${i}`,
    system: 'ps5',
    hero: `${tab}-${i}.jpg`,
  })),
) as Game[][]
const orbit = (tab: number, index = 0, games = tabs[tab] ?? []) => (
  <Orbit games={games} index={index} tab={tab} pictures aside={false} reduced={false} />
)
/** The pictures behind the ring, and how much is seen of each once it has faded. */
const behind = (view: ReturnType<typeof renderNative>) =>
  view
    .findAll('Image')
    .filter((n) => String(n.props.src).endsWith('.jpg'))
    .map((n) => [n.props.src, (n.props.style as { opacity: number }).opacity])

it('never shows the ring of another tab before it slides in, and keeps the old one', async () => {
  const bridge = installMockBridge()
  const view = renderNative(orbit(0), { bridge })
  const cases = () => view.findAll('View').filter((n) => n.props.testID === 'flat-focus').length
  await wait(1000)
  bridge.commits.length = 0
  act(() => view.rerender(orbit(1)))
  await wait(1)
  const made = bridge.commits.flat().filter(([kind]) => kind === 1)
  const shifts = made.flatMap(([, , , props]) => {
    const [move] =
      (props as { style?: { transform?: { translateY?: number }[] } }).style?.transform ?? []
    return move?.translateY ?? []
  })
  expect(shifts, 'one ring is made, and it starts out of sight').toEqual([1000])
  expect(cases(), 'both are there').toBe(26)
  await wait(1000)
  expect(cases()).toBe(13)
})

it('changes what is behind the ring once that rests, and at once where nothing moves', async () => {
  const view = renderNative(orbit(0))
  const colour = () =>
    view
      .findAll('View')
      .map((n) => n.props.style as { width?: number; backgroundColor?: string })
      .find((style) => style?.width === 1920 && style.backgroundColor)?.backgroundColor
  await wait(1)
  expect(behind(view), 'the first is there at once').toEqual([['0-0.jpg', 0.32]])
  const first = colour()

  // A held button. No picture is read for the games on the way.
  for (let i = 1; i <= 5; i++) {
    act(() => view.rerender(orbit(0, i)))
    await wait(80)
    expect(behind(view)).toEqual([['0-0.jpg', 0.32]])
    expect(colour()).toBe(first)
  }
  await wait(470)
  expect(behind(view), 'the last turn is not over').toEqual([['0-0.jpg', 0.32]])
  await wait(50)
  expect(behind(view), 'one goes as the other comes').toEqual([
    ['0-0.jpg', 0],
    ['0-5.jpg', 0.32],
  ])
  expect(colour()).not.toBe(first)

  act(() => view.rerender(orbit(0, 6)))
  await wait(100)
  act(() => view.rerender(orbit(0, 5)))
  await wait(1000)
  expect(behind(view).at(-1), 'back in time: nothing changed').toEqual(['0-5.jpg', 0.32])

  const still = (index: number) => (
    <Orbit games={tabs[0] ?? []} index={index} pictures aside={false} reduced />
  )
  act(() => view.rerender(still(7)))
  expect(behind(view)).toEqual([['0-7.jpg', 0.32]])
  act(() => view.rerender(<Orbit games={[]} index={0} pictures aside={false} reduced={false} />))
  await wait(1000)
  expect(behind(view).filter(([, opacity]) => opacity)).toEqual([])
})

it('waits for the end of a slide to another tab as well', async () => {
  const view = renderNative(orbit(0))
  await wait(1000)
  act(() => view.rerender(orbit(1)))
  await wait(680)
  expect(behind(view)).toEqual([['0-0.jpg', 0.32]])
  await wait(40)
  expect(behind(view)).toEqual([
    ['0-0.jpg', 0],
    ['1-0.jpg', 0.32],
  ])
  act(() => view.rerender(orbit(1, 1)))
  await wait(600)
  expect(behind(view).at(-1), 'a turn in that tab is shorter').toEqual(['1-1.jpg', 0.32])
})

it('lets a picture fade, whatever is found or chosen meanwhile', async () => {
  const [a, b] = tabs[0] as [Game, Game]
  const found = (hero?: string) => orbit(0, 1, [a, { ...b, hero }])
  const view = renderNative(orbit(0, 0, [a, b]))
  await wait(1000)
  act(() => view.rerender(found()))
  await wait(500)
  // Found while the ring turns: that puts nothing off.
  act(() => view.rerender(found('small.jpg')))
  await wait(80)
  expect(behind(view)).toEqual([
    ['0-0.jpg', 0],
    ['small.jpg', 0.32],
  ])
  act(() => view.rerender(found('better.jpg')))
  await wait(20)
  expect(behind(view)).toEqual([
    ['0-0.jpg', 0],
    ['small.jpg', 0],
    ['better.jpg', 0.32],
  ])
  act(() => view.rerender(orbit(1, 0, [])))
  await wait(750)
  expect(behind(view).at(-1), 'an empty tab').toEqual(['better.jpg', 0])
  act(() => view.rerender(orbit(0)))
  await wait(600)
  expect(behind(view).at(-1)).toEqual(['better.jpg', 0])
  await wait(150)
  expect(behind(view).slice(-2)).toEqual([
    ['better.jpg', 0],
    ['0-0.jpg', 0.32],
  ])
})

it('keeps its cases when a panel opens after a change of tab', async () => {
  const bridge = installMockBridge()
  const aside = (on: boolean) => (
    <Orbit games={tabs[1] ?? []} index={0} tab={1} pictures aside={on} reduced={false} />
  )
  const view = renderNative(orbit(0), { bridge })
  await wait(1000)
  act(() => view.rerender(aside(false)))
  await wait(1500)
  bridge.commits.length = 0
  act(() => view.rerender(aside(true)))
  await wait(100)
  act(() => view.rerender(aside(false)))
  await wait(100)
  expect(bridge.commits.flat().filter(([kind]) => kind === 1)).toEqual([])
})

it('fades from an empty list to the first games there are, without a wait', async () => {
  const view = renderNative(orbit(0, 0, []))
  await wait(1000)
  act(() => view.rerender(orbit(1)))
  await wait(20)
  expect(behind(view)).toEqual([['1-0.jpg', 0.32]])
  const ground = view.findAll('View').find((n) => {
    const style = n.props.style as { width?: number; backgroundColor?: string } | undefined
    return style?.width === 1920 && style.backgroundColor
  })
  expect(ground?.props.transition).toMatchObject({ props: ['backgroundColor'] })
})

it('stays where it is when the clock of the console is set back', async () => {
  const view = renderNative(orbit(0))
  const middle = () =>
    view
      .findAll('View')
      .map((n) => n.props.style as { transform?: { translateY?: number }[] } | undefined)
      .flatMap((style) => style?.transform?.[0]?.translateY ?? [])
  await wait(1000)
  act(() => view.rerender(orbit(1)))
  await wait(1000)
  vi.setSystemTime(Date.now() - 3_600_000)
  act(() => view.rerender(orbit(1, 1)))
  await wait(20)
  expect(middle(), 'one ring, in its place').toEqual([0])
})

it('shows a picture that is found later for the same game', async () => {
  const [game] = tabs[0] ?? []
  if (!game) throw new Error('no game')
  const one = (hero?: string) => (
    <Orbit games={[{ ...game, hero }]} index={0} pictures aside={false} reduced={false} />
  )
  const view = renderNative(one())
  await wait(1000)
  act(() => view.rerender(one('found.jpg')))
  await wait(10)
  await wait(10)
  const found = view.findAll('Image').find((n) => n.props.src === 'found.jpg')
  expect(found?.props.style).toMatchObject({ opacity: 0.32 })
})
