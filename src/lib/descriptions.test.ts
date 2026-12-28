import { describe, expect, it } from 'vitest'
import samples from '../../samples.json'
import { describeGame } from './descriptions'
import texts from './descriptions.json'
import { gameKey } from './titles'

describe('describeGame', () => {
  const names = Object.values(samples).flatMap((games) => games.map((g) => g.name))
  it.each(names)('knows %s, from samples.json', (name) => {
    expect(describeGame(name)?.about).toBeTruthy()
    expect(describeGame(name)?.story).toBeTruthy()
  })

  it('knows a game however the console spells it', () => {
    const tsushima = describeGame('Ghost of Tsushima')
    expect(tsushima).toBeDefined()
    expect(describeGame("Ghost of Tsushima DIRECTOR'S CUT")).toBe(tsushima)
    expect(describeGame('GHOST OF TSUSHIMA™')).toBe(tsushima)
    expect(describeGame('Red Dead Redemption II')).toBe(describeGame('Red Dead Redemption 2'))
  })

  it('says nothing about a game it does not know', () => {
    expect(describeGame('Some Homebrew 0.1')).toBeUndefined()
  })

  it('fits: one line on the home screen, two on the page of the game', () => {
    const all = Object.entries(texts as unknown as Record<string, [string, string]>)
    for (const [title, [about, story]] of all) {
      expect(about.length, title).toBeLessThanOrEqual(60)
      expect(story.length, title).toBeLessThanOrEqual(180)
      expect(story, title).toMatch(/[.]$/)
    }
    // Two spellings of one title would hide one of the texts.
    expect(new Set(all.map(([title]) => gameKey(title))).size).toBe(all.length)
  })
})
