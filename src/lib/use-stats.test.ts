import { act, installMockBridge, renderNative } from '@prosperokit/testing'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Game } from './games'
import type { AllStats, Trophies } from './stats'
import type { GameStats } from './use-stats'

const server = {
  readStats: vi.fn<() => Promise<AllStats>>(),
  fetchPlayed: vi.fn<(ask: { data: { user: number | null } }) => Promise<AllStats>>(),
  fetchTrophies:
    vi.fn<(ask: { data: { titleId: string; user: number | null } }) => Promise<Trophies | null>>(),
}
vi.mock('@/server/stats', () => server)
const user = vi.fn<() => Promise<{ id: number | null }>>()
vi.mock('@prosperokit/native/client', async (original) => ({
  ...(await original<object>()),
  custom: { shelf: { user } },
}))

const TROPHIES = { earned: 2, total: 4, platinum: 0, gold: 1, silver: 0, bronze: 1 }

const game = (id: string, change: Partial<Game> = {}) =>
  ({ id, title: `Game ${id}`, system: 'ps5', installed: true, ...change }) as Game

interface Shown {
  game?: Game
}

let useStats: typeof import('./use-stats').useStats
let last: GameStats | undefined

function Info({ game }: Shown) {
  last = useStats(game)
  return null
}

/** Shows one game at a time, the way the shelf does. */
function open(platform: 'ps5' | 'host') {
  const bridge = installMockBridge()
  bridge.syncResults['app.info'] = { platform, titleId: 'PPSA91671', version: '1', uptimeMs: 0 }
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const element = (shown: Shown) =>
    createElement(QueryClientProvider, { client }, createElement(Info, shown))
  const view = renderNative(element({}), { bridge })
  return {
    show: (game: Game) => view.rerender(element({ game })),
    wait: (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms)),
    close: view.unmount,
  }
}

describe('useStats', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    // As if the app was started again.
    vi.resetModules()
    ;({ useStats } = await import('./use-stats'))
    last = undefined
    user.mockReset().mockResolvedValue({ id: null })
    server.readStats.mockReset().mockResolvedValue({ PPSA00001: { playSeconds: 60 } })
    server.fetchPlayed.mockReset().mockResolvedValue({ PPSA00001: { playSeconds: 120 } })
    server.fetchTrophies.mockReset().mockResolvedValue(TROPHIES)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows what was saved at once, then what the console says', async () => {
    const shelf = open('ps5')
    shelf.show(game('PPSA00001'))
    await shelf.wait(10)
    expect(last).toEqual({ stats: { playSeconds: 60 }, sample: false })
    await shelf.wait(3000)
    expect(server.fetchPlayed, 'the shelf opens first').not.toHaveBeenCalled()
    await shelf.wait(1500)
    expect(server.fetchPlayed).toHaveBeenCalledExactlyOnceWith({ data: { user: null } })
    expect(last?.stats?.playSeconds).toBe(120)
  })

  it('asks for the trophies of a game that stays in focus, once', async () => {
    const shelf = open('ps5')
    shelf.show(game('PPSA00001'))
    await shelf.wait(500)
    shelf.show(game('PPSA00002'))
    await shelf.wait(500)
    expect(server.fetchTrophies, 'both were only passed').not.toHaveBeenCalled()
    await shelf.wait(200)
    expect(server.fetchTrophies).toHaveBeenCalledExactlyOnceWith({
      data: { titleId: 'PPSA00002', user: null },
    })
    expect(last?.stats).toEqual({ trophies: TROPHIES })
    shelf.show(game('PPSA00001'))
    await shelf.wait(100)
    shelf.show(game('PPSA00002'))
    await shelf.wait(1000)
    expect(server.fetchTrophies).toHaveBeenCalledTimes(1)
  })

  it('asks for the play times once each time the app is started', async () => {
    const shelf = open('ps5')
    await shelf.wait(5000)
    shelf.close()
    const again = open('ps5')
    await again.wait(5000)
    expect(server.fetchPlayed).toHaveBeenCalledTimes(1)
  })

  it('asks for the figures of whoever is signed in', async () => {
    user.mockResolvedValue({ id: 7 })
    const shelf = open('ps5')
    shelf.show(game('PPSA00001'))
    await shelf.wait(5000)
    expect(server.fetchPlayed).toHaveBeenCalledOnce()
    expect(server.fetchTrophies).toHaveBeenCalledOnce()
    expect(server.fetchPlayed).toHaveBeenLastCalledWith({ data: { user: 7 } })
    expect(server.fetchTrophies).toHaveBeenLastCalledWith({
      data: { titleId: 'PPSA00001', user: 7 },
    })
  })

  it('does not ask about apps, or games that are not installed', async () => {
    const shelf = open('ps5')
    shelf.show(game('PPSA00001', { system: 'media' }))
    await shelf.wait(1000)
    expect(last).toEqual({ stats: undefined, sample: false })
    shelf.show(game('ps5:game', { installed: false }))
    await shelf.wait(1000)
    expect(last).toEqual({ stats: undefined, sample: false })
    expect(server.fetchTrophies).not.toHaveBeenCalled()
  })

  it('goes on with what was saved when the console does not answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    server.fetchPlayed.mockRejectedValue(new Error('no answer'))
    server.fetchTrophies.mockRejectedValue(new Error('no answer'))
    const shelf = open('ps5')
    shelf.show(game('PPSA00001'))
    await shelf.wait(5000)
    expect(last).toEqual({ stats: { playSeconds: 60 }, sample: false })
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('makes figures up on a desktop only, and says so', async () => {
    const shelf = open('host')
    shelf.show(game('ps5:game', { installed: false }))
    await shelf.wait(5000)
    const { stats, sample } = last ?? {}
    expect(sample).toBe(true)
    expect(stats?.playSeconds).toBeGreaterThan(0)
    expect(stats?.trophies?.total).toBeGreaterThan(0)
    shelf.show(game('NPXS40047', { system: 'app' }))
    expect(last).toEqual({ stats: undefined, sample: false })
    for (const fn of Object.values(server)) expect(fn).not.toHaveBeenCalled()
  })

  it('makes up the same likely figures for a title every time', async () => {
    const { sampleStats } = await import('./use-stats')
    const now = Date.UTC(2026, 11, 26)
    const seen = new Set<number | undefined>()
    for (let i = 0; i < 200; i++) {
      const title = `Game ${i}`
      const stats = sampleStats({ title, system: 'ps5' }, now)
      expect(sampleStats({ title, system: 'ps5' }, now)).toEqual(stats)
      seen.add(stats.playSeconds)
      expect(stats.lastPlayed).toBeLessThanOrEqual(now)
      const { earned, total, platinum, gold, silver, bronze } = stats.trophies as Trophies
      expect(platinum + gold + silver + bronze).toBe(earned)
      expect(earned).toBeLessThanOrEqual(total)
      expect(platinum === 1, 'the platinum is for having all the others').toBe(earned === total)
    }
    expect(seen.size).toBeGreaterThan(100)
    expect(sampleStats({ title: 'Game', system: 'n64' }, now).trophies).toBeUndefined()
  })
})
