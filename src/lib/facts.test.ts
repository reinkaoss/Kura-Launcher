import { describe, expect, it } from 'vitest'
import { shorten } from './facts'

describe('shorten', () => {
  it('leaves alone what fits', () => {
    expect(shorten('Short enough.', 60)).toBe('Short enough.')
  })

  it('ends with a sentence when that fills most of the room', () => {
    expect(shorten('One whole sentence here. Then another that is too long.', 40)).toBe(
      'One whole sentence here.',
    )
  })

  it('otherwise ends between two words', () => {
    expect(shorten('A poker game, with jokers and more', 16)).toBe('A poker game…')
  })
})
