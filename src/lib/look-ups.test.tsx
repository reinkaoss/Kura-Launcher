import { renderNative } from '@prosperokit/testing'
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { Offline } from './busy'

let starting = false
let endStart = () => {}
vi.mock('./safe-start', () => ({
  isStarting: () => starting,
  startEnded: () =>
    new Promise<void>((done) => {
      endStart = () => {
        starting = false
        done()
      }
    }),
}))
const { freeLookUps, holdLookUps, lookLater, lookNow, useLookUps } = await import('./look-ups')

let client: QueryClient
/** Those that have started, and what ends each. */
let started: string[]
let end: Record<string, (error?: Error) => void>
const look = (name: string) => () => {
  started.push(name)
  return new Promise<void>((done, failed) => {
    end[name] = (error) => (error ? failed(error) : done())
  })
}
const soon = () => new Promise((done) => setTimeout(done))

type Kind = 'covers' | 'heroes' | 'logos'
const kinds = new Map<Kind, ReturnType<typeof useLookUps>['lookUps']>()
function Ask({ name }: { name: Kind }) {
  kinds.set(name, useLookUps(client, name).lookUps)
  return null
}
function kind(name: Kind) {
  renderNative(<Ask name={name} />)
  const lookUps = kinds.get(name)
  if (!lookUps) throw new Error('not drawn')
  return lookUps
}

beforeEach(() => {
  client = new QueryClient()
  started = []
  end = {}
  starting = false
})

it('starts one at a time, whatever kind it is, and first what somebody waits for', async () => {
  kind('covers').run('a', look('cover'))
  kind('heroes').run('a', look('hero'))
  kind('logos').run('a', look('logo'))
  void lookNow(client, look('search'))
  await soon()
  for (const [i, name] of ['cover', 'search', 'hero', 'logo'].entries()) {
    expect(started).toHaveLength(i + 1)
    expect(started.at(-1)).toBe(name)
    end[name]?.()
    await soon()
  }
})

it('starts one that nobody waits for last, never beside another, and not under the marker', async () => {
  starting = true
  const version = lookLater(client, look('version'))
  await soon()
  expect(started, 'the marker of a start is there').toEqual([])
  kind('covers').run('a', look('cover'))
  void lookNow(client, look('search'))
  endStart()
  await soon()
  for (const [i, name] of ['search', 'version', 'cover'].entries()) {
    expect(started, 'one at a time').toHaveLength(i + 1)
    expect(started.at(-1)).toBe(name)
    end[name]?.()
    await soon()
  }
  await expect(version).resolves.toBeUndefined()
  // And none once the app is closing.
  holdLookUps(client)
  void lookLater(client, look('again'))
  await soon()
  expect(started).not.toContain('again')
  freeLookUps(client)
})

it('goes on after one that failed', async () => {
  const search = lookNow(client, look('search'))
  kind('covers').run('a', look('cover'))
  await soon()
  end.search?.(new Error('blocked'))
  await expect(search).rejects.toThrow('blocked')
  await soon()
  expect(started).toEqual(['search', 'cover'])
})

it('starts none that waited while the marker is there or the app is closing', async () => {
  kind('covers').run('a', look('cover'))
  kind('heroes').run('a', look('hero'))
  await soon()
  starting = true
  holdLookUps(client)
  end.cover?.()
  await soon()
  expect(started).toEqual(['cover'])
  freeLookUps(client)
  await soon()
  expect(started, 'the marker is still there').toEqual(['cover'])
  endStart()
  await soon()
  expect(started).toEqual(['cover', 'hero'])
})

it('asks again for one that was refused because look-ups were switched off', async () => {
  const covers = kind('covers')
  for (const [error, again] of [
    [new Offline(), true],
    [new Error('nothing there'), false],
  ] as const) {
    covers.run('a', look('cover'))
    await soon()
    // What is left of an error on its way from the server.
    end.cover?.(new Error(error.message))
    await soon()
    expect(covers.mayAsk('a')).toBe(again)
  }
})
