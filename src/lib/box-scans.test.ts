import { describe, expect, it } from 'vitest'
import { isArt, isScan } from './box-scans'

describe('isArt', () => {
  it('goes by the name that a look-up gave the picture', () => {
    // Wikipedia's picture of this one has the shape of a PS5 box, to the millimetre.
    expect(isArt('data://covers/ps5-grand-theft-auto-vi.png', 'ps5')).toBe(true)
    expect(isArt('data://covers/ps4-bloodborne--box.jpg', 'ps4')).toBe(false)
    expect(isScan('data://covers/ps4-bloodborne--box.jpg')).toBe(true)
  })

  it('leaves the others to their shape', () => {
    // Picked by hand, from scans and pictures alike.
    expect(isArt('data://covers/own-PPSA38500-1x2y.jpg', 'ps5')).toBe(false)
    expect(isArt('data://covers/n64-super-mario-64.png', 'n64')).toBe(false)
    expect(isArt('data://icons/PPSA38500.png', 'ps5')).toBe(false)
    expect(isArt(undefined, 'ps5')).toBe(false)
  })
})
