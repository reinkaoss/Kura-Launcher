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
    readFile: async ({ path }: { path: string }) => files.get(path),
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
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])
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
    expect(await savedLogos()).toEqual({})
    expect(await fetchLogo(ps5)).toEqual({ file: 'data://logos/ps5.png' })
    expect(asked).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cb/PlayStation_5_logo_and_wordmark.svg/250px-PlayStation_5_logo_and_wordmark.svg.png',
    ])
    expect(files.get('data://logos/ps5.png')).toBe(png)
    expect(await fetchLogo(ps5)).toEqual({ file: 'data://logos/ps5.png' })
    expect(asked).toHaveLength(1)
    expect(await savedLogos()).toEqual({ ps5: 'data://logos/ps5.png' })
  })

  it('remembers that there is none, but not that the site was busy', async () => {
    status = 429
    expect(await fetchLogo(ps5)).toEqual({ file: null, later: true })
    expect(await savedLogos()).toEqual({})
    // It is not even asked before it has had a rest.
    expect(await fetchLogo(ps5)).toEqual({ file: null, later: true })
    expect(asked).toHaveLength(1)
    resetSources()
    status = 404
    expect(await fetchLogo(ps5)).toEqual({ file: null })
    expect(await savedLogos()).toEqual({ ps5: null })
  })

  it('looks again when the app has a better one', async () => {
    const old = { ps5: { from: 'a/ab/Old.svg', file: 'data://logos/ps5.png' } }
    files.set('data://logos.json', JSON.stringify(old))
    expect(await savedLogos()).toEqual({})
    await fetchLogo(ps5)
    expect(JSON.parse(String(files.get('data://logos.json'))).ps5.from).toContain(
      SYSTEM_LOGOS.ps5?.from,
    )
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
