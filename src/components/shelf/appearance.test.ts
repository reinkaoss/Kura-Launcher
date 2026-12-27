import { renderNative } from '@prosperokit/testing'
import { createElement } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Appearance } from './appearance'
import { classic, defaults, type Look, looks, type Preferences } from './layout'

let preferences: Preferences
const save = vi.fn((next: Preferences) => {
  preferences = next
  return true
})
vi.mock('./layout-store', () => ({ useLayout: () => ({ preferences, save }) }))

/** What the row says with this look, and the look after a press on it. */
function preset(look: Look) {
  preferences = { ...defaults, appearance: look }
  const view = renderNative(
    createElement(Appearance, { close: () => {}, anchor: { current: null } }),
  )
  const row = view.find('settings-item-preset')
  if (!row) throw new Error('There is no such row.')
  const { text } = row
  view.fireEvent(row, 'press')
  view.unmount()
  return { text, next: preferences.appearance }
}

beforeEach(() => save.mockClear())

it('goes from one preset to the next', () => {
  const { text, next } = preset(classic)
  expect(text).toContain('Everything about the game')
  expect(text).toMatch(/Classic$/)
  expect(next).toEqual({ preset: 'Minimal', ...looks.Minimal })
})

it('says when a preset was changed, and first goes back to it', () => {
  const collector: Look = { preset: 'Collector', ...looks.Collector }
  const { text, next } = preset({ ...collector, idle: 60 })
  expect(text).toContain('Based on Collector.')
  expect(text).toMatch(/Custom$/)
  expect(next).toEqual(collector)
})
