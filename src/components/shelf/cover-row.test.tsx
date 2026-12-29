import { renderNative } from '@prosperokit/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Game } from '@/lib/games'
import { SYSTEM_IDS } from '@/lib/systems'
import { CoverRow, rowOffset, rowPlaces, rowWindow } from './cover-row'

vi.mock('@/lib/library', () => ({
  useSettings: () => ({ settings: { cases3d: false } }),
  useSystemLogo: () => undefined,
}))

/** Where the cover at `index` begins on the screen. */
const row = (count: number) => rowPlaces(Array.from({ length: count }, () => ({ system: 'ps5' })))
/** From one cover to the next, and how wide one is. */
const [STEP, WIDE] = [116, 98]
const left = (index: number, count: number) => 96 + index * STEP - rowOffset(index, row(count))

describe('the row of covers', () => {
  it('stays where it is while all of it fits', () => {
    for (let index = 0; index < 15; index++) expect(rowOffset(index, row(15))).toBe(0)
  })

  it('keeps the focus in the middle, but for both ends', () => {
    expect(left(0, 60)).toBe(96)
    expect(left(5, 60)).toBe(96 + 5 * 116)
    for (const index of [8, 30, 51]) expect(left(index, 60) + 49).toBe(960)
    expect(left(59, 60) + 98, 'the last one ends at the margin').toBe(1824)
  })

  it('moves by no more than one cover at a time', () => {
    for (let index = 1; index < 60; index++) {
      const moved = rowOffset(index, row(60)) - rowOffset(index - 1, row(60))
      expect(moved).toBeGreaterThanOrEqual(0)
      expect(moved).toBeLessThanOrEqual(116)
    }
  })

  it('has every cover that is on the screen before and after a step, and few others', () => {
    const all = row(500)
    for (let index = 0; index < 500; index += 7) {
      const [first, end] = rowWindow(index, all)
      expect(first).toBeLessThanOrEqual(index)
      expect(end).toBeGreaterThan(index)
      expect(end - first).toBeLessThanOrEqual(25)
      for (const from of [index - 1, index, index + 1]) {
        if (from < 0 || from > 499) continue
        const x = (i: number) => 96 + i * 116 - rowOffset(from, all)
        if (first > 0) expect(x(first - 1) + 98).toBeLessThanOrEqual(0)
        if (end < 500) expect(x(end)).toBeGreaterThanOrEqual(1920)
      }
    }
    expect(rowWindow(0, [])).toEqual([0, 0])
    expect(rowWindow(1, row(2))).toEqual([0, 2])
  })
})

it('gives each cover the width of its box, and one height to all but the low ones', () => {
  const places = rowPlaces([{ system: 'ps5' }, { system: 'snes' }, { system: 'media' }])
  for (const [i, { left, width }] of places.entries())
    if (i) expect(left).toBe((places[i - 1]?.left ?? 0) + (places[i - 1]?.width ?? 0) + 18)
    else expect([left, width]).toEqual([0, WIDE])
  const [tall, wide] = places
  expect(wide?.width).toBeGreaterThan(tall?.width ?? 0)
  expect(wide?.height).toBeLessThan(tall?.height ?? 0)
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
