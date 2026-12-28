import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SYSTEM_LOGOS } from '../lib/system-logos'

const files = new Map<string, string | Uint8Array>()
const asked: string[] = []
let status = 200
let body = new Uint8Array()
let platform = 'host'

vi.mock('@prosperokit/native/server', () => ({
  system: { info: async () => ({ platform }) },
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) =>
      path === 'data://settings.json' && platform === 'host'
        ? '{"onlineArt":true}'
        : files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      files.set(path, data)
    },
    mkdir: async () => {},
  },
  http: {
    request: async ({ url }: { url: string }) => {
      asked.push(url)
      return { status, body }
    },
  },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))

const { fetchLogo, savedLogos } = await import('./logos')
const { resetSources } = await import('./covers')
// 256 by 256, as much of a picture as is looked at.
const png = new Uint8Array(24)
png.set([0x89, 0x50, 0x4e, 0x47])
png.set([0, 0, 1, 0, 0, 0, 1, 0], 16)
const ps5 = { data: { system: 'ps5' } } as const

beforeEach(() => {
  files.clear()
  asked.length = 0
  status = 200
  body = png
  platform = 'host'
  resetSources()
})

describe('console logos', () => {
  it('saves one from Wikimedia, and never asks for it again', async () => {
    expect(await savedLogos()).toEqual({ logos: {}, oldLogos: [] })
    expect(await fetchLogo(ps5)).toEqual({ file: 'data://logos/ps5.png' })
    expect(asked).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cb/PlayStation_5_logo_and_wordmark.svg/250px-PlayStation_5_logo_and_wordmark.svg.png',
    ])
    expect(files.get('data://logos/ps5.png')).toBe(png)
    expect(await fetchLogo(ps5)).toEqual({ file: 'data://logos/ps5.png' })
    expect(asked).toHaveLength(1)
    expect(await savedLogos()).toEqual({ logos: { ps5: 'data://logos/ps5.png' }, oldLogos: [] })
  })

  it('remembers that there is none, but not that the site was busy', async () => {
    status = 429
    expect(await fetchLogo(ps5)).toEqual({ file: null, later: true })
    expect(await savedLogos()).toEqual({ logos: {}, oldLogos: [] })
    // It is not even asked before it has had a rest.
    expect(await fetchLogo(ps5)).toEqual({ file: null, later: true })
    expect(asked).toHaveLength(1)
    resetSources()
    status = 404
    expect(await fetchLogo(ps5)).toEqual({ file: null })
    expect(await savedLogos()).toEqual({ logos: { ps5: null }, oldLogos: [] })
  })

  describe('when the app has a better one', () => {
    const file = 'data://logos/ps5.png'
    const save = (old: string | null) =>
      files.set('data://logos.json', JSON.stringify({ ps5: { from: 'a/ab/Old.svg', file: old } }))

    it('shows the one it has until the other is there', async () => {
      save(file)
      expect(await savedLogos()).toEqual({ logos: { ps5: file }, oldLogos: ['ps5'] })
      status = 429
      expect(await fetchLogo(ps5)).toEqual({ file: null, later: true })
      expect(await savedLogos()).toEqual({ logos: { ps5: file }, oldLogos: ['ps5'] })
      resetSources()
      status = 200
      expect(await fetchLogo(ps5)).toEqual({ file })
      expect(files.get(file)).toBe(png)
      expect(await savedLogos()).toEqual({ logos: { ps5: file }, oldLogos: [] })
      expect(JSON.parse(String(files.get('data://logos.json'))).ps5.from).toContain(
        SYSTEM_LOGOS.ps5?.from,
      )
    })

    it('keeps the one it has when the other does not exist', async () => {
      save(file)
      status = 404
      expect(await fetchLogo(ps5)).toEqual({ file })
      expect(await savedLogos()).toEqual({ logos: { ps5: file }, oldLogos: [] })
    })

    it('looks again where there was none before', async () => {
      save(null)
      expect(await savedLogos()).toEqual({ logos: {}, oldLogos: [] })
      expect(await fetchLogo(ps5)).toEqual({ file })
    })
  })

  it('asks nobody on a console where that is switched off', async () => {
    platform = 'ps5'
    await expect(fetchLogo(ps5)).rejects.toThrow()
    expect(asked).toEqual([])
  })

  it('has no logo for what is no console', async () => {
    expect(await fetchLogo({ data: { system: 'media' } })).toEqual({ file: null })
    expect(asked).toEqual([])
  })
})
