import { describe, expect, it } from 'vitest'
import type { ShelfId } from '@/lib/games'
import { defaultShelfName, renameShelf, shelfName, tabsFor, visibleTabs } from './top-bar'

it('keeps the current tab among those that fit', () => {
  const all: ShelfId[] = ['all', 'ps5', 'ps4', 'ps3', 'ps2', 'n64', 'snes', 'switch', 'switch2']
  expect(visibleTabs(all, 'all', 4)).toEqual(['all', 'ps5', 'ps4', 'ps3'])
  expect(visibleTabs(all, 'n64', 4)).toEqual(['ps3', 'ps2', 'n64', 'snes'])
  expect(visibleTabs(all, 'switch2', 4)).toEqual(['n64', 'snes', 'switch', 'switch2'])
  expect(visibleTabs(['all', 'ps5'], 'ps5', 4)).toEqual(['all', 'ps5'])
})

describe('tab names', () => {
  it('shows your own name, and the normal one when there is none', () => {
    expect(shelfName('all')).toBe('All games')
    expect(shelfName('ps5')).toBe('PS5')
    expect(shelfName('ps5', {})).toBe('PS5')
    expect(shelfName('ps5', { ps4: 'Old ones' })).toBe('PS5')
    expect(shelfName('ps5', { ps5: '  Sony  ' })).toBe('Sony')
    expect(shelfName('all', { all: 'Everything' })).toBe('Everything')
    expect(shelfName('ps5', { ps5: '' })).toBe('PS5')
    expect(shelfName('ps5', { ps5: '   ' })).toBe('PS5')
    expect(defaultShelfName('ps5')).toBe('PS5')
    expect(defaultShelfName('all')).toBe('All games')
  })

  it('saves a new name trimmed, and leaves the other names alone', () => {
    const names = { ps4: 'Old ones' }
    expect(renameShelf(names, 'ps5', '  Sony ')).toEqual({ ps4: 'Old ones', ps5: 'Sony' })
    expect(renameShelf(names, 'ps4', 'Older')).toEqual({ ps4: 'Older' })
    expect(names).toEqual({ ps4: 'Old ones' })
    expect(renameShelf({}, 'ps5', 'A name that is far too long')).toEqual({
      ps5: 'A name that is far',
    })
  })

  it('forgets a name that is empty or the normal one', () => {
    const names = { ps4: 'Old ones', ps5: 'Sony' }
    expect(renameShelf(names, 'ps5', '')).toEqual({ ps4: 'Old ones' })
    expect(renameShelf(names, 'ps5', '   ')).toEqual({ ps4: 'Old ones' })
    expect(renameShelf(names, 'ps5', 'PS5')).toEqual({ ps4: 'Old ones' })
    expect(renameShelf(names, 'all', 'All games')).toEqual(names)
  })

  it('draws fewer tabs when long names would push the clock away', () => {
    const all: ShelfId[] = ['all', 'ps5', 'ps4', 'ps3', 'ps2', 'n64', 'snes', 'switch', 'switch2']
    const some = all.slice(0, 6)
    expect(tabsFor(some, 'ps3')).toEqual(some)
    // Counted as if each of them were bold, or the last one would be cut off while it is.
    expect(tabsFor(all, 'ps3')).toEqual(some)

    const long = Object.fromEntries(all.map((id) => [id, 'Eighteen letters!!']))
    const drawn = tabsFor(all, 'ps3', long)
    expect(drawn.length).toBeLessThan(6)
    expect(drawn).toContain('ps3')
    expect(tabsFor(all, 'ps3', long, 0)).toEqual(['ps3'])
  })
})
