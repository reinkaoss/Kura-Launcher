import { describe, expect, it } from 'vitest'
import { shorten } from './facts'

describe('shorten', () => {
  it('leaves alone what fits', () => {
    expect(shorten('Short enough.', 60)).toBe('Short enough.')
  })

  it('takes a short first sentence rather than half of the next', () => {
    expect(shorten('The poker game. It is a hypnotically satisfying one.', 40)).toBe(
      'The poker game.',
    )
    expect(shorten('Go! This is where it all began, version 1.5 of it', 30)).toBe(
      'Go! This is where it all…',
    )
  })

  it('ends with a sentence when that fills most of the room', () => {
    expect(shorten('One whole sentence here. Then another that is too long.', 40)).toBe(
      'One whole sentence here.',
    )
  })

  it('ends with a part of a sentence when that is most of the room', () => {
    expect(shorten('A new land with new characters, new abilities and new foes.', 48)).toBe(
      'A new land with new characters.',
    )
  })

  it('otherwise ends between two words', () => {
    expect(shorten('A poker game with jokers and more', 16)).toBe('A poker game…')
  })
})
