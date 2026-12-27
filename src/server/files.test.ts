import { beforeEach, describe, expect, it, vi } from 'vitest'
import { savedEditsSchema } from '../lib/games'
import { defaultSettings } from '../lib/settings'

const files = new Map<string, string>()
let readable = true
vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => {
      if (!readable) throw new Error('input/output error')
      return files.get(path)
    },
    writeFile: async ({ path, data }: { path: string; data: string }) => {
      files.set(path, data)
    },
    rename: async ({ from, to }: { from: string; to: string }) => {
      files.set(to, files.get(from) ?? '')
      files.delete(from)
    },
  },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))

const { inTurn, readCache } = await import('./files')
const { savedEdits, savedSettings } = await import('./settings')
const SETTINGS = 'data://settings.json'
const EDITS = 'data://edits.json'

describe('saved files', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    files.clear()
    readable = true
  })

  it('starts with the defaults when nothing was saved', async () => {
    expect(await savedSettings()).toEqual(defaultSettings)
    expect(await savedEdits()).toEqual({})
  })

  it('sets a damaged file aside, so that the next save does not replace it', async () => {
    files.set(SETTINGS, '{"steamGridDbKey": "mi')
    expect(await savedSettings()).toEqual(defaultSettings)
    expect([...files]).toEqual([[`${SETTINGS}.bad`, '{"steamGridDbKey": "mi']])
  })

  it('takes a file that cannot be read for that, not for an empty one', async () => {
    files.set(EDITS, '{}')
    readable = false
    await expect(savedEdits()).rejects.toThrow('input/output error')
    expect(files.has(EDITS)).toBe(true)
    // What can be looked up again is no reason not to open the shelf.
    expect(await readCache(EDITS, savedEditsSchema, {})).toEqual({})
  })

  it('keeps every change it understands', async () => {
    const edits = {
      a: { title: 'Zelda', system: 'n64' },
      b: { system: 'a console of the future', hidden: true },
      c: 'nonsense',
    }
    files.set(EDITS, JSON.stringify(edits))
    expect(await savedEdits()).toEqual({ a: edits.a, b: { hidden: true }, c: {} })
    expect(files.has(EDITS)).toBe(true)
  })

  it('adds to a file one at a time, also after a failure', async () => {
    const add = (n: number) => () =>
      Promise.resolve(files.get('n') ?? '').then((all) => void files.set('n', `${all}${n}`))
    const failed = inTurn(() => Promise.reject(new Error('full')))
    await Promise.all([expect(failed).rejects.toThrow('full'), inTurn(add(1)), inTurn(add(2))])
    expect(files.get('n')).toBe('12')
  })
})
