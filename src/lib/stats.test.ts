import { describe, expect, it } from 'vitest'
import { lastPlayed, played, playTime, progress } from './stats'

describe('stats', () => {
  it('says it in short below a case, and nothing for a game that was only looked at', () => {
    expect(played(59)).toBeUndefined()
    expect(played(45 * 60 + 59)).toBe('45 min played')
    expect(played(3600)).toBe('1 h played')
    expect(played(86 * 3600 + 59 * 60)).toBe('86 h played')
  })

  it('says how long a game was played', () => {
    expect(playTime(0)).toBe('Under a minute')
    expect(playTime(59)).toBe('Under a minute')
    expect(playTime(60)).toBe('1 min')
    expect(playTime(45 * 60 + 59)).toBe('45 min')
    expect(playTime(2 * 3600)).toBe('2 h')
    expect(playTime(2 * 3600 + 14 * 60 + 30)).toBe('2 h 14 min')
    expect(playTime(123 * 3600 + 60)).toBe('123 h 1 min')
  })

  it('says when a game was last played, by the day and not by the hour', () => {
    const now = new Date(2026, 11, 26, 0, 30).getTime()
    const at = (day: number, hour = 12) => lastPlayed(new Date(2026, 11, day, hour).getTime(), now)
    expect(at(26, 0)).toBe('Today')
    expect(at(25, 23), 'an hour and a half ago').toBe('Yesterday')
    expect(at(25, 0)).toBe('Yesterday')
    expect(at(24)).toBe('2 days ago')
    expect(at(20)).toBe('6 days ago')
    expect(at(19)).toBe('19/12/2026')
    expect(at(1)).toBe('01/12/2026')
    expect(at(27), 'a clock that was set back').toBe('Today')
  })

  it('is not put off by the days on which the clocks change', () => {
    for (let day = 1; day <= 365; day++) {
      const now = new Date(2026, 0, day, 0, 5).getTime()
      expect(lastPlayed(new Date(2026, 0, day - 1, 0, 1).getTime(), now)).toBe('Yesterday')
      expect(lastPlayed(new Date(2026, 0, day - 3, 23, 59).getTime(), now)).toBe('3 days ago')
    }
  })

  it('says how far along the trophies are', () => {
    const some = { earned: 4, total: 9, platinum: 0, gold: 1, silver: 1, bronze: 2 }
    expect(progress(some), 'each counts the same').toBe(44)
    const totals = { platinum: 1, gold: 2, silver: 2, bronze: 4 }
    expect(progress(some, totals), '150 points of 300').toBe(50)
    const all = { earned: 8, total: 9, platinum: 0, gold: 2, silver: 2, bronze: 4 }
    expect(progress(all, totals), 'the platinum adds nothing').toBe(100)
    expect(progress({ ...some, earned: 299, total: 300 }), '100 is only for all of them').toBe(99)
    expect(progress({ ...some, earned: 0, total: 0 })).toBe(0)
  })
})
