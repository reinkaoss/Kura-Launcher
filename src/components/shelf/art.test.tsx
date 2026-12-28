import { View } from '@prosperokit/react'
import { act, type Rendered, renderNative, type TestNode } from '@prosperokit/testing'
import type { ReactElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import type { Part } from '@/native-modules'

const settings = { cases3d: true }
const logos: Record<string, string> = {}
vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings }),
  useSystemLogo: (id: string) => logos[id],
}))
let marked = Promise.resolve()
vi.mock('@/lib/safe-start', () => ({ startMarked: () => marked, pictureRead: () => {} }))
const shelf = {
  ready: vi.fn(async () => {}),
  part: vi.fn<(ask: { uri: string; shape?: number }) => Promise<Part>>(),
}
vi.mock('@prosperokit/native/client', async (original) => ({
  ...(await original<object>()),
  custom: { shelf },
}))

const part = (more: Partial<Part> = {}): Part => ({
  left: 0,
  top: 0,
  width: 1,
  height: 1,
  ratio: 2,
  black: [],
  mixed: false,
  ...more,
})
const game = (more: Partial<Game> = {}) =>
  ({ id: 'a', title: 'Some Game', system: 'ps5', ...more }) as Game

let GameInfo: typeof import('./game-info').GameInfo
let Cover: typeof import('./cover').Cover
let FlatShelf: typeof import('./flat-shelf').FlatShelf
let stage: typeof import('@/lib/stage').stage

beforeEach(async () => {
  // As if the app was started again: the engine tells everything anew then.
  vi.resetModules()
  ;({ GameInfo } = await import('./game-info'))
  ;({ Cover } = await import('./cover'))
  ;({ FlatShelf } = await import('./flat-shelf'))
  ;({ stage } = await import('@/lib/stage'))
  settings.cases3d = true
  marked = Promise.resolve()
  for (const id in logos) delete logos[id]
  shelf.ready.mockClear()
  shelf.part.mockReset().mockImplementation(async () => part())
})

async function show(element: ReactElement) {
  const view = renderNative(element)
  await act(async () => {})
  return view
}

const info = (logo: string) => (
  <GameInfo
    changing={false}
    showStats={false}
    description={false}
    game={game({ logo })}
    details=""
    missing={false}
    area="cases"
    first={{ current: null }}
    onArea={() => {}}
    onPlay={() => {}}
    onMore={() => {}}
  />
)
const cover = (more: Partial<Game>) => <Cover game={game(more)} width={200} height={252} />

/** As the engine tells it, to every picture that is there. */
function load(view: Rendered, width: number, height: number) {
  for (const image of view.findAll('Image')) view.fireEvent(image, 'load', { width, height })
}
const style = (node: TestNode | undefined) => (node?.props.style ?? {}) as Record<string, unknown>
const texts = (view: Rendered) => view.findAll('rawtext').map((node) => node.text)

it('shows a logo that loaded after it was passed by', async () => {
  settings.cases3d = false
  const first = await show(info('data://a.png'))
  expect(style(first.findAll('Image')[0]).opacity, 'not before its shape is known').toBe(0)
  first.unmount()
  const again = await show(info('data://a.png'))
  expect(style(again.findAll('Image')[0])).toMatchObject({ opacity: 1, width: 480, height: 96 })
  again.unmount()

  settings.cases3d = true
  const looked = await show(info('data://a.png'))
  expect(style(looked.findAll('Image')[0])).toMatchObject({ opacity: 1, width: 192, height: 96 })
})

it('shows the title when a logo turned out unreadable after it was passed by', async () => {
  shelf.part.mockRejectedValue(new Error('not a picture'))
  const first = await show(info('data://a.png'))
  expect(first.find('title'), 'the engine may still read it').toBeNull()
  first.unmount()
  const again = await show(info('data://a.png'))
  expect(again.find('logo')).toBeNull()
  expect(texts(again)).toContain('Some Game')
})

it('shows a cover that loaded after it was passed by, cut like on its case', async () => {
  shelf.part.mockImplementation(async ({ shape }) =>
    part({ ratio: 2 / 3, height: shape ? 0.8 : 1 }),
  )
  const first = await show(cover({ cover: 'data://a.jpg' }))
  expect(shelf.part, 'the engine tells').not.toHaveBeenCalled()
  first.unmount()
  const again = await show(cover({ cover: 'data://a.jpg' }))
  expect(style(again.findAll('Image')[0])).toMatchObject({ opacity: 1, width: 200, height: 281 })
})

it('shows a cover that loaded while one view took the place of another', async () => {
  const at = (view: string) => <View key={view}>{cover({ cover: 'data://a.jpg' })}</View>
  const view = await show(at('Gallery'))
  view.rerender(at('Compact'))
  await act(async () => {})
  expect(style(view.findAll('Image')[0]).opacity).toBe(1)
})

it('resizes a logo within a fixed slot above the controls', async () => {
  let answer = (_: Part) => {}
  shelf.part.mockImplementation(
    () =>
      new Promise((done) => {
        answer = done
      }),
  )
  const view = await show(info('data://a.png'))
  load(view, 800, 100)
  expect(style(view.find('logo') ?? undefined).height).toBe(96)
  answer(part({ ratio: 8, width: 0.75 }))
  await act(async () => {})
  expect(style(view.find('logo') ?? undefined).height).toBe(80)
  expect(view.find('logo-slot')).not.toBeNull()
  expect(view.find('actions')).not.toBeNull()
})

it('has the title behind a cover that nobody can tell anything about', async () => {
  const source = 'http://127.0.0.1:8080/fs/icon0.png'
  const first = await show(cover({ cover: source }))
  expect(texts(first)).toEqual([])
  first.unmount()
  const again = await show(cover({ cover: source }))
  expect(texts(again).join(' ')).toBe('Some Game')
  expect(style(again.findAll('Image')[0]).opacity).toBe(1)
  load(again, 300, 450)
  expect(style(again.findAll('Image')[0]).opacity).toBe(1)
  expect(texts(again)).toEqual(['PS5'])
  expect(shelf.part, 'nothing is fetched').not.toHaveBeenCalled()
})

it.each(['off', 'broken'])('runs no native code when 3D cases are %s', async (how) => {
  if (how === 'off') settings.cases3d = false
  else stage.fail('stopped drawing')
  const view = await show(cover({ cover: 'data://a.jpg' }))
  load(view, 300, 450)
  expect(view.findAll('Image')[0]?.props.resizeMode).toBe('cover')
  expect(style(view.findAll('Image')[0]).opacity).toBe(1)
  await show(info('data://b.png'))
  expect(shelf.ready).not.toHaveBeenCalled()
  expect(shelf.part).not.toHaveBeenCalled()
})

it('waits until it is known whether the native code closed the app last time', async () => {
  let know = () => {}
  marked = new Promise((done) => {
    know = done
  })
  const view = await show(info('data://a.png'))
  expect(shelf.ready).not.toHaveBeenCalled()
  // It did: 3D cases are turned off in the same breath.
  settings.cases3d = false
  know()
  await act(async () => {})
  expect(shelf.part).not.toHaveBeenCalled()
  load(view, 300, 100)
  expect(style(view.findAll('Image')[0])).toMatchObject({ opacity: 1, width: 288, height: 96 })
})

it('draws black lettering in the colour of the text, exactly over it', async () => {
  const place = { left: 0.5, top: 0.8, width: 0.25, height: 0.1 }
  shelf.part.mockResolvedValue(part({ left: 0.1, width: 0.8, black: [place] }))
  const view = await show(info('data://a.png'))
  const box = style(view.find('lettering') ?? undefined)
  const [whole, over] = view.findAll('Image').map(style)
  expect(box).toMatchObject({ left: 77, top: 77, width: 48, height: 9 })
  expect(over?.tintColor).toBe('#ffffff')
  expect(whole?.tintColor).toBeUndefined()
  expect(over?.width).toBe(whole?.width)
  expect(Number(box.left) + Number(over?.left)).toBeCloseTo(Number(whole?.left))
  expect(Number(box.top) + Number(over?.top)).toBeCloseTo(Number(whole?.top))
})

it('asks once for the part of a cover, in focus and beside it', async () => {
  const games = ['a', 'b'].map((id) => game({ id, system: 'psp', cover: `data://${id}.jpg` }))
  const view = await show(<FlatShelf games={games} index={0} lifted={false} />)
  load(view, 600, 900)
  await act(async () => {})
  view.rerender(<FlatShelf games={games} index={1} lifted={false} />)
  await act(async () => {})
  expect(shelf.part).toHaveBeenCalledTimes(2)
})

it('prints nothing on a strip that is too low for it', async () => {
  logos.ps5 = 'data://logos/ps5.png'
  const loadedCover = async (width: number) => {
    const view = await show(
      <Cover game={game({ cover: 'data://a.jpg' })} width={width} height={999} />,
    )
    load(view, 300, 450)
    return view.findAll('Image').map((node) => node.props.src)
  }
  expect(await loadedCover(200)).toContain(logos.ps5)
  expect(await loadedCover(122)).not.toContain(logos.ps5)
})

it("draws the console's strip on a picture that only has the shape of a box", async () => {
  logos.ps5 = 'data://logos/ps5.png'
  const pictures = async (source: string) => {
    const view = await show(cover({ cover: source }))
    load(view, 282, 353)
    return view.findAll('Image').map((node) => node.props.src)
  }
  expect(await pictures('data://covers/ps5-some-game.png')).toContain(logos.ps5)
  expect(await pictures('data://covers/ps5-some-game--box.png')).not.toContain(logos.ps5)
})

it('fits the whole title on a cover without a picture', async () => {
  const lines = async (title: string) =>
    texts(await show(cover({ title }))).filter((text) => text !== 'PS5')
  expect(await lines('The Legend of Zelda: Ocarina of Time')).toEqual([
    'The Legend',
    'of Zelda:',
    'Ocarina of',
    'Time',
  ])
  expect(await lines('Red Dead Redemption 2')).toEqual(['Red Dead', 'Redemption 2'])
  expect(await lines('N+')).toEqual(['N+'])
})
