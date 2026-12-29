import { renderNative } from '@prosperokit/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS } from '@/lib/systems'
import { CoverRow, rowOffset, rowWindow } from './cover-row'

vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings: { cases3d: false } }),
  useSystemLogo: () => undefined,
}))

/** Where the cover at `index` begins on the screen. */
const left = (index: number, count: number) => 96 + index * 116 - rowOffset(index, count)

describe('the row of covers', () => {
  it('stays where it is while all of it fits', () => {
    for (let index = 0; index < 15; index++) expect(rowOffset(index, 15)).toBe(0)
  })

  it('keeps the focus in the middle, but for both ends', () => {
    expect(left(0, 60)).toBe(96)
    expect(left(5, 60)).toBe(96 + 5 * 116)
    for (const index of [8, 30, 51]) expect(left(index, 60) + 49).toBe(960)
    expect(left(59, 60) + 98, 'the last one ends at the margin').toBe(1824)
  })

  it('moves by no more than one cover at a time', () => {
    for (let index = 1; index < 60; index++) {
      const moved = rowOffset(index, 60) - rowOffset(index - 1, 60)
      expect(moved).toBeGreaterThanOrEqual(0)
      expect(moved).toBeLessThanOrEqual(116)
    }
  })

  it('has every cover that is on the screen before and after a step, and few others', () => {
    for (let index = 0; index < 500; index += 7) {
      const [first, end] = rowWindow(index, 500)
      expect(first).toBeLessThanOrEqual(index)
      expect(end).toBeGreaterThan(index)
      expect(end - first).toBeLessThanOrEqual(25)
      for (const from of [index - 1, index, index + 1]) {
        if (from < 0 || from > 499) continue
        const x = (i: number) => 96 + i * 116 - rowOffset(from, 500)
        if (first > 0) expect(x(first - 1) + 98).toBeLessThanOrEqual(0)
        if (end < 500) expect(x(end)).toBeGreaterThanOrEqual(1920)
      }
    }
    expect(rowWindow(0, 0)).toEqual([0, 0])
    expect(rowWindow(1, 2)).toEqual([0, 2])
  })
})

describe('CoverRow', () => {
  let view: ReturnType<typeof renderNative>
  afterEach(() => view.unmount())
  const games = Array.from({ length: 40 }, (_, i) => ({
    id: `${i}`,
    title: `Game ${i}`,
    system: 'ps5',
  })) as Game[]

  it.each(SYSTEM_IDS)('has the title on a cover of %s without a picture', (system) => {
    const list = games.slice(0, 3).map((game) => ({ ...game, system }))
    view = renderNative(<CoverRow games={list} index={0} shown aside={false} reduced />)
    for (const { title } of list) expect(view.find('cover-row')?.text).toContain(title)
  })

  it('marks the game in focus, and only that one', () => {
    view = renderNative(<CoverRow games={games} index={20} shown aside={false} reduced />)
    expect(view.find('row-focus')?.text).toContain('Game 20')
    expect(view.find('row-focus')?.text).not.toContain('Game 21')
    expect(view.find('cover-row')?.text).toContain('Game 21')
    expect(view.find('cover-row')?.text).not.toContain('Game 39')
  })
})
