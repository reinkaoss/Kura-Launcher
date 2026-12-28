import { renderNative } from '@prosperokit/testing'
import { afterEach, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { layouts } from './layout'
import { ViewPreview } from './view-preview'

vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings: { cases3d: false } }),
  useSystemLogo: () => undefined,
}))

let view: ReturnType<typeof renderNative>
afterEach(() => view.unmount())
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
  expect(text).not.toContain('Game 20')
})

it.each(SYSTEM_IDS)('has a disc for %s only where its games came on one', (id) => {
  show(games(2, id), 'Disc')
  expect(view.find('flat-disc') !== null).toBe(system(id).case.disc !== undefined)
})
