import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string | Uint8Array>()
const web = new Map<string, Uint8Array>()
const asked: string[] = []
/** Files the console lists but cannot read: websrv hangs up halfway. */
const broken = new Set<string>()
let platform: 'ps5' | 'host' = 'ps5'
let websrv = true

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      if (!path.startsWith('data://')) throw new Error(`${path} is not ours to write`)
      files.set(path, data)
    },
  },
  http: {
    request: async ({ url, method = 'GET' }: { url: string; method?: string }) => {
      expect(method, 'nothing but reading').toBe('GET')
      const path = url.replace('http://127.0.0.1:8080/fs', '')
      asked.push(path)
      if (!websrv) throw new Error('connection refused')
      if (broken.has(path)) throw new Error('connection closed')
      const body = web.get(path)
      return { status: body ? 200 : 404, body: body ?? new TextEncoder().encode('<html>404') }
    },
  },
  system: { info: async () => ({ platform, titleId: 'PPSA91671' }) },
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

const unpack = (packed: string) => new Uint8Array(gunzipSync(Buffer.from(packed, 'base64')))

/**
 * An app.db with two people, made once with SQLite itself. The first has the
 * Store, a game played for over two hours, one played on another console
 * only and one never played; the second played the first game later.
 */
const DATABASE = unpack(
  'H4sIAAAAAAACE+1Xy27TQBSdazuPRkSqxCJilVkS5SHbcV4NSJjUSBFNmiaWaGAROYmrWnJtmpgAy4hv4QNY8gls2fAFbNl0ARIbrh3ybEKKQKIlORprfM+9Oprx3BnfaRwdGI5OT+zemebQNGEIAHlAKSGEwydEpuB+PmMAWQ+OpJ5JPjcYvrt2ALuv5N+jwvkjWhGIYXX1V/1zE79BS3vh2J7dctpmy+jYlmGd2C1ezOaldEbKZFvCCofvHAKReByGdxytbepuFAY5uuW4gQsmU6orsqpQVX54oNAF513HcEy93KWqcqzSWr1cketN+lhpJqjnqWpnuueL3Wf8kaP4r2YwIzsa+QzBjj6Dnw27HUO22FCEtuu/0Qh7h/QXAh9hAGl8+a9R4gLRSLFISK3WkHlEWj3t6bqIR3lSEJNCngr8Hu+2FDqFQo5P8gI2ys/QMhuI3kaR4FhEVF/aE4nCnMSIRgmR8vkp/ZTxJIrMWEI4tCajEPklEkjjKApLaIzO70lIZ1KCmI6eJsCdI062WjtuSDwv5RqO3ZuqZ+fU3f3PwQcCF/AZPuHLFjd0I7NRmGQ1N2uJ7KwlMLfY6M4kN8LwjbCkQuARvMfuz2qz4YAN4PaCN+ykDlpSLa2guUt10ZKgK9dHCWpqfUfudPR+XzWQ3EdttVxRRo6aqb3Wu/uas9pxaJVsq2+bsxHPPa+rN/WWq2rsRtZ/wen5v0vgHTGgTXafBPyRZBI6lxfQNruLdmj1kqF3bi6x4cC3PjdyK+jgFXIjd01zo+L//atGbtVVI7fzl28uYe9u9pZg2+K6ogmjcgGWlgvS8nIBaXEtfS/krf8F/v+3n3lD4P7/J4m0vf9vNn4Awh4t1gAUAAA=',
)
/** The same of an older firmware: one person, no play times, only `lastAccessTime`. */
const OLDER = unpack(
  'H4sIAAAAAAACEwsO9MksSVVIyy/KTSxRMGZgYmBkZHBQUGBgADIZGJgZEIARiFnQ+IQAE4NetAkv4w8GJkYRBkYRxpUMQwA0CjGyi1tbMzZalyQm5aSWJOXEZybn52XmpeXHGxiZWZgYm5qYmuEQZnIOcnUMcVUIcXTycVXAoUijJLMkJ9UzRSHENSJEISDI09cxKFLB2zVSRyEnsbjEMTk5tbg4JDM3VcEFaFaIp6+rpi8Tm3iiNSNDZl5KakVxYQ4w1uITS0vywfx4HPbEG+KQAMUrB8ivvKCIZLzNAESjYHgBZUZmeeuAgGBHAyAwNAJGvq6hka6RgYKhgZUBCOkBxbnA8f+ZAYhGwcgAPMzynPBkAQAQXD43AAYAAA==',
)
/** A TRPTITLE.DAT: gold and a bronze earned, the platinum and another bronze not. */
const TROPHIES = unpack(
  'H4sIAAAAAAACEwsxCnBhYGSAAhYFBuyACYc4Q4hRCEw/TjWogBVEHABikC4WqGABQp4DRASgyjNvwKIfGTAyDFmA4R9G4sNySPiHCSmeh4N/mIe2f+D5iypg99P3N5flV/o36ZW+0RLO/iDftb8+3+K1h2/z69UMrxfsIcJ+UHoXpKH/mGhsPjPDKBgFowAreMmQ+bsx+uYb8eNaS41ttdUilj+UPqxyUu8QX8+v3jYtewDQSx7xgAgAAA==',
)

const FIRST = 0x10000000
const SECOND = 0x10000001
const FOLDER = '/system_data/priv/mms/?fmt=json'
const APP_DB = '/system_data/priv/mms/app.db'
const NPBIND = '/system_data/priv/appmeta/PPSA00001/trophy2/npbind.dat'
const NPBIND_IN_GAME = '/user/app/PPSA00001/sce_sys/trophy2/npbind.dat'
const TRPTITLE = '/user/home/10000000/trophy2/nobackup/data/NPWR12345_00/TRPTITLE.DAT'

const EARNED = {
  earned: 2,
  total: 4,
  platinum: 0,
  gold: 1,
  silver: 0,
  bronze: 1,
  totals: { platinum: 1, gold: 1, silver: 0, bronze: 2 },
}
const PLAYED = {
  PPSA00001: { playSeconds: 8040, lastPlayed: Date.UTC(2026, 11, 20, 18, 40, 5) },
  PPSA00002: { lastPlayed: Date.UTC(2026, 10, 2, 8) },
}
const PLAYED_BY_SECOND = { PPSA00001: { playSeconds: 60, lastPlayed: Date.UTC(2026, 11, 24, 12) } }

const text = (s: string) => new TextEncoder().encode(s)
const listing = (...names: { name: string; size?: number; mtime?: number }[]) =>
  text(JSON.stringify(names.map((f) => ({ mode: '-', size: 0, mtime: 0, ...f }))))

function serve(body: Uint8Array, { mtime = 1, size = body.length } = {}) {
  web.set(FOLDER, listing({ name: '.' }, { name: 'app.db', size, mtime }))
  web.set(APP_DB, body)
}

describe('stats', () => {
  let stats: typeof import('./stats')
  const warn = vi.spyOn(console, 'warn')
  let warnings = 0

  beforeEach(async () => {
    files.clear()
    web.clear()
    asked.length = 0
    broken.clear()
    platform = 'ps5'
    websrv = true
    warnings = 0
    warn.mockReset()
    warn.mockImplementation(() => {})
    // As if the app was started again.
    vi.resetModules()
    stats = await import('./stats')
  })

  afterEach(() => {
    expect(warn, 'nothing goes wrong unnoticed').toHaveBeenCalledTimes(warnings)
  })

  it('knows nothing at first', async () => {
    expect(await stats.readStats()).toEqual({})
    expect(asked).toEqual([])
  })

  it('reads the play times of whoever is signed in, and remembers them', async () => {
    serve(DATABASE)
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(PLAYED)
    expect(await stats.readStats()).toEqual(PLAYED)
    expect(await stats.fetchPlayed({ data: { user: SECOND } })).toEqual(PLAYED_BY_SECOND)
    expect(await stats.readStats(), 'nothing of the first person is left').toEqual(PLAYED_BY_SECOND)
  })

  it('takes whoever played last when nobody says who is signed in', async () => {
    serve(DATABASE)
    expect(await stats.fetchPlayed({ data: { user: null } })).toEqual(PLAYED_BY_SECOND)
  })

  it('downloads the database only when it changed', async () => {
    serve(DATABASE)
    await stats.fetchPlayed({ data: { user: FIRST } })
    asked.length = 0
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(PLAYED)
    expect(await stats.fetchPlayed({ data: { user: null } })).toEqual(PLAYED)
    expect(asked).toEqual([FOLDER, FOLDER])
    serve(DATABASE, { mtime: 2 })
    await stats.fetchPlayed({ data: { user: FIRST } })
    expect(asked).toContain(APP_DB)
  })

  it('makes do with what an older firmware has', async () => {
    serve(OLDER)
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual({
      PPSA00001: { lastPlayed: Date.UTC(2026, 11, 20, 10) },
    })
  })

  it('leaves a database alone that is very large, and keeps what it knew', async () => {
    serve(DATABASE)
    await stats.fetchPlayed({ data: { user: FIRST } })
    asked.length = 0
    serve(DATABASE, { mtime: 2, size: 33 << 20 })
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(PLAYED)
    expect(asked).toEqual([FOLDER])
  })

  it('keeps what it knew when the database is damaged or gone', async () => {
    serve(DATABASE)
    await stats.fetchPlayed({ data: { user: FIRST } })
    serve(DATABASE.subarray(0, 700), { mtime: 2 })
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(PLAYED)
    expect(await stats.fetchPlayed({ data: { user: SECOND } }), 'but not for others').toEqual({})
    warnings = 2
    web.clear()
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(PLAYED)
    expect(await stats.readStats()).toEqual(PLAYED)
  })

  it('reads the trophies of a game and keeps them beside its play time', async () => {
    serve(DATABASE)
    web.set(NPBIND_IN_GAME, text('\0\0NPWR12345_00\0'))
    web.set(TRPTITLE, TROPHIES)
    const ask = { data: { titleId: 'PPSA00001', user: FIRST } }
    expect(await stats.fetchTrophies(ask)).toEqual(EARNED)
    expect(asked, 'the copy the console made comes first').toEqual([
      NPBIND,
      NPBIND_IN_GAME,
      TRPTITLE,
    ])
    const both = { ...PLAYED, PPSA00001: { ...PLAYED.PPSA00001, trophies: EARNED } }
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual(both)
    expect(await stats.readStats()).toEqual(both)
    web.delete(TRPTITLE)
    expect(await stats.fetchTrophies(ask), 'what was known stays').toEqual(EARNED)
    expect(await stats.fetchTrophies({ data: { ...ask.data, user: SECOND } })).toBeNull()
  })

  it('finds the only person there is when nobody says who is signed in', async () => {
    web.set(NPBIND, text('NPWR12345_00'))
    web.set(TRPTITLE, TROPHIES)
    const ask = { data: { titleId: 'PPSA00001', user: null } }
    web.set(
      '/user/home/?fmt=json',
      listing({ name: '.' }, { name: '10000000' }, { name: '1000001a' }),
    )
    expect(await stats.fetchTrophies(ask), 'there are two').toBeNull()
    web.set('/user/home/?fmt=json', listing({ name: '.' }, { name: '10000000' }))
    expect(await stats.fetchTrophies(ask)).toEqual(EARNED)
  })

  it('does not ask for the trophies of a PS4 game, or with a made up title ID', async () => {
    for (const titleId of ['CUSA00001', 'PPSA00001/../../x', 'n64:super mario 64']) {
      expect(await stats.fetchTrophies({ data: { titleId, user: FIRST } })).toBeNull()
    }
    expect(asked).toEqual([])
  })

  it('asks a console without websrv once', async () => {
    websrv = false
    warnings = 1
    expect(await stats.fetchPlayed({ data: { user: FIRST } })).toEqual({})
    for (const titleId of ['PPSA00001', 'PPSA00002']) {
      expect(await stats.fetchTrophies({ data: { titleId, user: null } })).toBeNull()
    }
    expect(asked).toEqual([FOLDER])
  })

  it('goes on after one file that cannot be read, but not when websrv is gone', async () => {
    serve(DATABASE)
    web.set(NPBIND, text('NPWR12345_00'))
    broken.add(TRPTITLE)
    warnings = 1
    const ask = { data: { titleId: 'PPSA00001', user: FIRST } }
    expect(await stats.fetchTrophies(ask)).toBeNull()
    expect(await stats.fetchPlayed({ data: { user: FIRST } }), 'the rest is fine').toEqual(PLAYED)
    websrv = false
    warnings = 3
    asked.length = 0
    for (let i = 0; i < 5; i++) await stats.fetchTrophies(ask)
    expect(asked, 'two in a row are enough').toEqual([NPBIND, NPBIND_IN_GAME])
  })

  it("asks nothing on a desktop, where the address is somebody else's", async () => {
    platform = 'host'
    serve(DATABASE)
    expect(await stats.fetchPlayed({ data: { user: null } })).toEqual({})
    expect(await stats.fetchTrophies({ data: { titleId: 'PPSA00001', user: null } })).toBeNull()
    expect(asked).toEqual([])
    expect(files.size).toBe(0)
  })
})
