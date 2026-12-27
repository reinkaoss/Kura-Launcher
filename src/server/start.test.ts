import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MARKER = 'data://starting.json'
const files = new Map<string, string | Uint8Array>()
/** The calls that fail, as a console with its storage gone would have them. */
const broken = new Set<'exists' | 'writeFile' | 'remove'>()

function reach(call: 'exists' | 'writeFile' | 'remove') {
  if (broken.has(call)) throw new Error(`${call}: input/output error`)
}

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => {
      reach('exists')
      return files.has(path)
    },
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      reach('writeFile')
      files.set(path, data)
    },
    remove: async ({ path }: { path: string }) => {
      reach('remove')
      // Like the console: there is nothing to remove.
      if (!files.delete(path)) throw new Error('remove: no such file')
    },
  },
}))
// The server functions run in this process on the console too.
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = {
      validator: () => fn,
      handler: (run: unknown) => run,
    }
    return fn
  },
}))

const { beginStart, endStart } = await import('./start')

describe('starting the 3D shelf', () => {
  const warn = vi.spyOn(console, 'warn')

  beforeEach(() => {
    files.clear()
    broken.clear()
    warn.mockReset()
    warn.mockImplementation(() => {})
  })

  afterEach(() => {
    expect(warn, 'nothing goes wrong unnoticed').toHaveBeenCalledTimes(broken.size > 0 ? 1 : 0)
  })

  it('finds nothing wrong the first time', async () => {
    expect(await beginStart()).toEqual({ crashed: false })
    expect(files.has(MARKER), 'the marker is left for the next start to find').toBe(true)
  })

  it('reports a start that never finished', async () => {
    await beginStart()
    expect(await beginStart()).toEqual({ crashed: true })
    expect(await beginStart(), 'and again, until one finishes').toEqual({ crashed: true })
  })

  it('counts a marker a crash cut short', async () => {
    files.set(MARKER, '')
    expect(await beginStart()).toEqual({ crashed: true })
  })

  it('is clean again after a start that finished', async () => {
    await beginStart()
    await endStart()
    expect(files.has(MARKER)).toBe(false)
    expect(await beginStart()).toEqual({ crashed: false })
  })

  it('finishes quietly when there is nothing to finish', async () => {
    await expect(endStart()).resolves.toBeUndefined()
    await beginStart()
    await endStart()
    await expect(endStart()).resolves.toBeUndefined()
  })

  it('calls it clean when the marker cannot be looked for', async () => {
    files.set(MARKER, '{}')
    broken.add('exists')
    expect(await beginStart()).toEqual({ crashed: false })
  })

  it('says so when no marker can be left, as a crash would go unnoticed', async () => {
    broken.add('writeFile')
    await expect(beginStart()).rejects.toThrow('input/output error')
    expect(files.has(MARKER)).toBe(false)
  })

  it('still reports a marker it cannot write again', async () => {
    files.set(MARKER, '{}')
    broken.add('writeFile')
    expect(await beginStart()).toEqual({ crashed: true })
  })

  it('does not throw when the marker cannot be removed', async () => {
    await beginStart()
    broken.add('remove')
    await expect(endStart()).resolves.toBeUndefined()
    expect(files.has(MARKER), 'so the next start plays safe').toBe(true)
  })
})
