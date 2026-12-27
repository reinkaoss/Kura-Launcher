import { describe, expect, it } from 'vitest'
import {
  archiveTitle,
  artName,
  compareTitles,
  displayTitle,
  gameKey,
  sameGame,
  titleKey,
  titleLines,
} from './titles'

describe('titles', () => {
  it('reads and writes archive names', () => {
    const raw = 'Legend of Zelda, The - Ocarina of Time'
    expect(displayTitle(raw)).toBe('The Legend of Zelda: Ocarina of Time')
    expect(archiveTitle('The Legend of Zelda: Ocarina of Time')).toBe(raw)
    expect(archiveTitle('Bloodborne™')).toBe('Bloodborne')
  })

  it('compares spellings, not letters', () => {
    expect(titleKey('God of War Ragnarök')).toBe(titleKey('GOD OF WAR RAGNAROK™'))
    expect(titleKey('Ratchet & Clank')).toBe(titleKey('Ratchet and Clank'))
    expect(titleKey('Metroid Prime 4')).not.toBe(titleKey('Metroid Prime'))
    expect(artName('n64', 'Legend of Zelda, The - Ocarina of Time')).toBe(
      'n64-legend-of-zelda-ocarina-of-time',
    )
  })

  it('finds a game under a later edition, but never another game', () => {
    expect(sameGame("Ghost of Tsushima DIRECTOR'S CUT", 'Ghost of Tsushima')).toBe(true)
    expect(sameGame('The Last of Us™ Part II Remastered', 'The Last of Us Part II')).toBe(true)
    expect(sameGame('ELDEN RING NIGHTREIGN', 'Elden Ring')).toBe(false)
    expect(sameGame('Ghost of Tsushima: Legends (Unlock)', 'Ghost of Tsushima')).toBe(false)
  })

  it('reads Roman numerals as numbers, except where they are a name', () => {
    expect(sameGame('Red Dead Redemption II', 'Red Dead Redemption 2')).toBe(true)
    expect(sameGame('FINAL FANTASY 16', 'Final Fantasy XVI')).toBe(true)
    expect(sameGame('Mega Man X', 'Mega Man 10')).toBe(false)
    expect(sameGame("Marvel's Spider-Man 2", "Marvel's Spider-Man")).toBe(false)
    expect(gameKey('V Rising')).toBe('v rising')
    // Saved artwork keeps its name.
    expect(artName('ps4', 'The Last of Us Part II')).toBe('ps4-last-of-us-part-ii')
  })

  it('sorts without articles and with real numbers', () => {
    const sorted = ['Yakuza 10', 'The Last of Us', 'Yakuza 2', 'Astro Bot'].sort(compareTitles)
    expect(sorted).toEqual(['Astro Bot', 'The Last of Us', 'Yakuza 2', 'Yakuza 10'])
  })

  it('breaks a title between words, on no more lines than there are', () => {
    expect(titleLines('Returnal', 150, 18)).toEqual(['Returnal'])
    expect(titleLines('Horizon Zero Dawn: Complete Edition', 238, 18)).toEqual([
      'Horizon Zero Dawn:',
      'Complete Edition',
    ])
    // At the colon, even when the lines are not as long as each other then.
    expect(titleLines('Death Stranding 2: On the Beach', 188, 18)).toEqual([
      'Death Stranding 2:',
      'On the Beach',
    ])
    // No word is left alone, and a title that only just fails to fit is not cut.
    expect(titleLines('Animal Crossing: New Horizons', 640, 56)).toEqual([
      'Animal Crossing:',
      'New Horizons',
    ])
    expect(titleLines('Red Dead Redemption 2', 188, 18)).toEqual(['Red Dead', 'Redemption 2'])
    const long = titleLines('The Legend of Zelda: Echoes of Wisdom Deluxe Edition', 150, 18)
    expect(long).toHaveLength(2)
    expect(long.join(' ')).toBe('The Legend of Zelda: Echoes of Wisdom Deluxe Edition')
  })
})
