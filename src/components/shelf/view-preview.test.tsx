import { renderNative, type TestNode } from '@prosperokit/testing'
import { afterEach, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_LOGOS } from '@/lib/system-logos'
import { SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { layouts } from './layout'
import { ViewPreview } from './view-preview'

const logos: Record<string, string> = {}
vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings: { cases3d: false } }),
  useSystemLogo: (id: string) => logos[id],
}))

let view: ReturnType<typeof renderNative>
afterEach(() => {
  view.unmount()
  for (const id in logos) delete logos[id]
})
type Box = { left: number; top: number; width: number; height: number }
const box = (node: TestNode | null | undefined) => (node?.props.style ?? {}) as Box
const games = (count: number, id: SystemId = 'ps5') =>
  Array.from({ length: count }, (_, i) => ({
    id: `${i}`,
    title: `Game ${i}`,
    system: id,
  })) as Game[]
const show = (list: Game[], layout: (typeof layouts)[number]) => {
  view = renderNative(<ViewPreview games={list} layout={layout} empty="Nothing here" />)
  return view.find('view-preview')?.text ?? ''
}

it.each(layouts)('shows games in %s, or says that there are none', (layout) => {
  expect(show(games(3), layout)).not.toContain('Nothing here')
  // The covers of Compact are too small for letters.
  if (layout !== 'Compact') expect(view.find('view-preview')?.text).toContain('Game 0')
  view.unmount()
  expect(show([], layout)).toContain('Nothing here')
})

it('has the title of each game on its spine', () => {
  const text = show(games(6), 'Bookshelf')
  for (let i = 0; i < 6; i++) expect(text).toContain(`Game ${i}`)
})

it.each(SYSTEM_IDS)('shows whole spines of %s only, and several of them', (id) => {
  const text = show(games(40, id), 'Bookshelf')
  expect(text).toContain('Game 3')
  const widths =
    view.find('view-preview')?.children[0]?.children.map((node) => box(node).width) ?? []
  const all = widths.reduce((sum, width) => sum + width + 6, -6)
  expect(all).toBeLessThanOrEqual(730)
  expect(all + 6 + (widths.at(-1) ?? 0), 'one more has no room').toBeGreaterThan(730)
})

it.each(SYSTEM_IDS)(
  'has the sign of %s on a spine where it can be read, and the title below it',
  (id) => {
    logos[id] = 'data://logo.png'
    show(games(2, id), 'Bookshelf')
    const spine = box(view.find('view-preview')?.children[0]?.children[1])
    const [sign, title] = [box(view.find('spine-sign')), box(view.find('spine-title'))]
    if (!view.find('spine-sign')) return
    const logo = SYSTEM_LOGOS[id]
    const shape = (logo?.ratio ?? 1) / (logo?.part ?? 1)
    expect(sign.height).toBe(spine.width - 4)
    // Both are turned about their middle.
    const middle = sign.top + sign.height / 2
    expect(sign.width > sign.height * 1.2, 'along the spine').toBe(shape > 1.7)
    expect(middle - sign.width / 2).toBeCloseTo(4)
    expect(sign.left + sign.width / 2).toBeCloseTo(spine.width / 2)
    const begins = title.top + title.height / 2 - title.width / 2
    expect(begins).toBeGreaterThanOrEqual(middle + sign.width / 2)
    expect(begins + title.width).toBeLessThanOrEqual(spine.height)
    expect(title.width, 'room for a title').toBeGreaterThan(spine.height * 0.55)
  },
)

it.each(SYSTEM_IDS)('has a disc for %s only where its games came on one', (id) => {
  show(games(2, id), 'Disc')
  expect(view.find('flat-disc') !== null).toBe(system(id).case.disc !== undefined)
  const disc = view.find('flat-disc')
  if (!disc) return
  const front = box(disc.parent?.children[1])
  const at = box(disc)
  const seen = at.left + at.width - front.width
  expect(seen / at.width, 'a little less than half of it is out').toBeGreaterThan(0.4)
  expect(seen / at.width).toBeLessThan(0.5)
})
