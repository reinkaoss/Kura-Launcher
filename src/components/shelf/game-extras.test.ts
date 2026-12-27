import { expect, it } from 'vitest'
import { extras, gameExtras } from './game-extras'

const game = { id: 'CUSA90003', art: 'n64-mario-kart-64' }
it('keeps the local date and ignores malformed screenshot paths', () => {
  const data = extras.parse({
    CUSA90003: {
      release: '1996-12-14',
      screenshots: [
        '../x.jpg',
        'https://example.org/test.png',
        'one.png',
        'one.png',
        'two.jpg',
        'third.jpeg',
        'four.png',
      ],
    },
  })
  expect(gameExtras(game, data)).toEqual({
    genre: 'Kart racing',
    release: '1996-12-14',
    screenshots: [
      'data://screenshots/one.png',
      'data://screenshots/two.jpg',
      'data://screenshots/third.jpeg',
    ],
  })
})
it('falls back to the offline catalogue and leaves unknown dates blank', () => {
  expect(gameExtras(game, extras.parse({ [game.art]: { release: '2025-02-30' } })).release).toBe(
    1996,
  )
  expect(gameExtras({ art: 'unknown', id: 'game' }).release).toBeUndefined()
})
