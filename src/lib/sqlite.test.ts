import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { columnsOf, openSqlite } from './sqlite'

const unpack = (packed: string) => new Uint8Array(gunzipSync(Buffer.from(packed, 'base64')))

/**
 * Made once with SQLite itself (Python's sqlite3). Pages of 512 bytes with 32 of
 * them reserved; `tbl_iconinfo_0268435456` has 40 rows over two levels of pages,
 * every tenth with a long note on overflow pages, and `later` was added at the
 * end, with a value in the last row only. `plain` is WITHOUT ROWID.
 */
const SMALL = unpack(
  'H4sIAAAAAAACE+1ca2xcRxU+Z3dnH36t3+v3Xq9f62An97FPO8HX6ziNFb+SrElCFLlOvGktHLtNXEhu6UOqUAukhRIFAS2t1AJNESDxpw2tIqrQQoFSNbRKCxWiQID+QULQH5XgB3Pv7LXvbG/YJS2U2Dsa37Pn7My3c8+Ze+bM2Vnv3T2+sJIRji4fPza3IijgAERBFQQA8NC/DlgrXvrnsvAI+YsHNh+MEL0xvqnzbkbWQ5lwugNzgwgLS/OZkyduXaRqnJ27bWXZ4GdXDi/OLhxZXlpYOro8K8qxRESJRqKxWfkqb7gmHNcCJ13lDScbI8lrI902Xjyvvwzhm3gZL+FL+BO8iBeYkJZhjyfYP+gAz/T03mFJFMXYDXPHMkJM+NGTV85/+a+PPvA9mX5wvyT3i3FBEgdkcUARN9NBwBtD7zII1a1D4BpE1ICI2kDEOIg7ht5hCAnCEHwmQsRAiNggRDkEVXXlfLZi9FRseka4ns1Db2dH78xBkA0E2QZB4RC8Q28xhCGHjuBbQ5AMBMkGQeYQhl5hAHHUAbzlXhOAytq76cV4Uuvb6KWikV7Ka+ilrJxefCW6ZT357O8wns2X9ZcN+DI+iQ/h/XgX3opHcAZvwCR+BFvRjwh/hz/C6/BTeBa+C4/Cg3AP3AY3wQHYtQpV7gxidnhyotXKxVusXKzZykWbrFyk0copDVZODlg5qd7KiXUWTkrWWrlEjZWLV1u5WJWVi1ZauYjfyikVVk4ut3JSmZUTSy2cmCyxcgmflYt7rVzMY+WibisXIVZOcVk52bnKUSsE+BsqzP4v6S8r6ZN/P96JN+E0tXsvVsM/4Aq8BhfgW/AFuAtuht0wsNaz3hX0rGlcrWHSWk6cUKuZuIYTx9UqJq72u4K4ZgxXFdcsqlawZpWcOKKWMbGfEytqCRNXcKBUO1wzSXWzZmWcWFSzS1upVSwmVQcTl1hBxYTDxzWLD/0zu0Zy4pjp/zycOGo6NXeFK+iz2JhrpZjux8WJZdOnONfElGumnK4S6zBlkdTls3+5sZAfBDiIAzjwgS6Q9zjQExgcxM80r8wdXsxcZaW6itgxsmd0OD0qpIdT46NC6CqtQkK4RBBWFlYWM2PzQnp0f1qYnKJ/M+PjwvSesYnhPQeEXaMH+oT+fmFpeUVYuTkjhI8vf6pPWJjvpT1DRlchFJqk7jgUCjGI7aM7hmfG00LPXJ9wWAgf6e3pEw4uzp1YmV6cO5WZ3z63kjkkbKejS49NjPZRmBtvMd5ILxzLTC2NLC+dWF7M3CiMTaaFkZ2jI7vCNm8LH90miL19wpZNgvEpm7boA8wYA9AhTyxoGTqQEXoP42FJ7BNk2niRfvJxHVdvMTI1uTe9Z1j/lOWljDAzObZ7ZlQIZ5XRZyD09hZifxdcBHwQU/SJv3j9xWGTxB0IBPAOY5JRTS8sGZcObgIZovBCdo5wU+OTvcK+sfTOqZm0sGdq39j2zS4Db5uBt0xnzHHj4uHwDFH4ZJ9wqvd6iAP/vf3D8DPAX+Nr+Av8Mf4Qz+P38dv4OD6MZ/EBvBfvxlN4HD+B83gIP4ZTuBOHqa9QsA+7sA0DWIk+dNC14h34C/wJfgtvwCUK+D8vJOxEf49Geijp1kg3JV0a6aKkUyOdlHRopIOSkEZClLRrpJ0SQSMCJUGNBClp00gbJa0aaaWkRSMtlDRrpJmSJo00UdKokUZKGjTSQElAIwFK6jVST0mdRuooqdVILSU1GqmhpFoj1ZRUaaSKkkqNVFLi14ifkgqNVFBSrtHlHf1lGimjpFQjpZSUaKSEEp9GfJR4NeKlxKMRDyVujbgpIRohlLg04qLEqREnJQ7N5XD6/JoLnV6/Voj9PXSbh0/gUeyE38M5OMrt+orx//9l/C8aAKINgMTboAD7O7EN8Os4h21QLPzUL8mZ+klD7cn3ql0SObU7fmUGjgM+BrEWOxoQCRvLJXkIcAx7cz4+bvSN2/RNcH1xnxmQFlBK9aEX6/qshUyAopbWX1VdhT38hv+HVoBH4OM64cpguSe4xeK7JLbwSTYrn8SvfO7nnKky1tmzuvNmnW0WPYlf9Ihi7tE/e6LUq4N86dgqClv4JJuVT+JXPufbG30W6GmLQuzvhimg0f5+rIXX4Qxlrr2kanKMzlY7yWa5k/jlrv5FM1eUqs7BYKueZLPsSfyyVyOZiaXBqpyZy2JWySZolfigtRJcqcqcAbBoVbIJVyU+XC3fYqasUv4cDBavSjYBq8QHrCXnzfxWqiIHg0Wukk3oKvGhq/esWlL48++Grbr9RxHhApyiTIFlsJFXsszuUba5R5m/xxi4Uw38zcns5mSbm5P5m9tyrxrIKiiQg5ENzG38k8z7p96vqPVZjPocDOamZBs3JfNuqrNfzabXzrTUGW7qmxNrqTeGYuOmZN5NBVXa6L2VolalanPsz6JPySb8lPnws+nnZj42X9GnSS0MAP4Sn8VvFPO/12X+V99QmjtFR7kr6F3dJYt57Y/dUANxQD+8C7+DS/AMPA6n4dOQgUm663wFf4CP4efxdpzHCYzZGl+R1CCTCpxYVLP7yaBVLCfVbJjRxuWqE55WrllcbWbNWjhxTG1i4mZOHFUbmbiJA424G7lmiuk5GjixbDqDACeWzOe73vh2xJJV5+4zqXbcbTQLc+KEmk2j9HDiuBpirbutI1Vivi6uWVRtZ806OXFEbWegHZxYUQXWOsSByt72AlxAta0DKtZ1UQuwf01RS+u3FmD/2qKW1m8twP51RS1taP8PRS2t20oK2f8TOGPN/3zYJdWWsyNn2145mffbstlRc28x2JqTmmB5KDmR9wuzmec8qZacAbAElGyTgJL5BNT4H8xdS6o5B4MloGSbBJTMJ6C2nzO3OKmmHAyWh5Jt8lAyn4fa5jP3Q4Xs//1084ev4gv49Ps6/0fL88Xzfx/q+T89EeAocwb/g/2/vhmGL+r5n+fxKTyHX8PTeCfegocxjTswgZuwBSsQ4G9wBS7Di/AMfAceoR3+S8VyK0oybOUSPVYu3m3lYl1WLtpp5SIdVk4JWTm53cpJgpUTg9YJlmy7Po+3FqDyJkUUinWd1gLs31zU0vqtBdi/pail9VsLsH9rUUsb2v+3FbW0of1/sKilDe3/oail9VfVAs9ylxu/AdwB8Dn9cs0pO4HPVCnsEI0i5T1kvzJrHh54eG/QOERzvn8VhR2iUcS8B+0XThYtbvvsNxZifzdMAz6Gh7ABXoWzlHkfZaRbnwnOtZnAcqdKPO+ReXjhN+bRiK1dDGQtv8NAYnkPzcNTqm+kM2cILG2qRPMem4cnbjePXYx05ICws21KJP+vXr56n3lIYySUA5L96YmS93cvcHrOPNKxtT1HGeyQmyLn/ekL3G38z4b8zz+mAR+il2L5QMpo2MvMvpbJZCZL5j36DH9+2jxN5BnpyZk97DsMJZH36DNc3q92FJ7/B3yraLQNWv4FYdSRwgBGAAA=',
)
/** Pages of 65536 bytes; `kinds` has one row for every way a value is stored. */
const LARGE = unpack(
  'H4sIAAAAAAACE+3OPWtTURgA4Htz2iT9iC1KuGPvqKCCbSzdtErAoQ5qhoJTircQTG5Km4q6tP4BF8HVycHFTXDv4ugPcHAQF0Hc3Dxes+ikk9vzcN7DeT/O4dy5tTWYFPnueH/Un+RrSZKmaXI1z5MkqVdRS36brWLmjzxN/q2eXLzbaf0aju+SagEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPCfraf1LMvSm5P+zrC4PyjvHUy32vXb3c1eN+9tXtvq5tPS2bI/KvJed7t3Pn9wrlXdXYpXkvg9fo2f44f4Pp7EN/FlfBafxL24G3vxRtUGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADg7xpLob1Yjsti/lRon94ZjneSeLTcCu2VSfFwcvLq09vn3148fd1cDFmrGO1NHi0thHZjv+gPf2x+ubCbbF9eng9ZfTQoDw/ix+mT6fJcVRmUk/VOshKnTjVDNltVOhvH05HFRshmqnxt9ajqLtRDFqpstVN152dDVquSS+tHsTkT2ml13jiuh3BmrvploxbazcfF/riRhnZSHg6HPwE7fvfQAAACAA==',
)

const ICONS = 'tbl_iconinfo_0268435456'

describe('sqlite', () => {
  it('lists the tables and their columns, and not the indexes', () => {
    expect(openSqlite(SMALL).tables).toEqual([
      {
        name: ICONS,
        columns: [
          'titleId',
          'title "Name"',
          'lastPlayedDate',
          'playedTimeOnConsole',
          'note',
          'size',
          'later',
        ],
      },
      { name: 'other', columns: ['x', 'y'] },
      { name: 'plain', columns: ['id', 'v'] },
    ])
  })

  it('reads every row in order, over several levels of pages', () => {
    const rows = openSqlite(SMALL).rows(ICONS, [
      'playedTimeOnConsole',
      'titleId',
      'title "Name"',
      'lastPlayedDate',
      'size',
    ])
    expect(rows).toHaveLength(40)
    rows.forEach((row, i) => {
      expect(row).toEqual({
        titleId: `PPSA${10000 + i}`,
        'title "Name"': `Game ${i} é世🎮`,
        lastPlayedDate: `2026-12-${String((i % 28) + 1).padStart(2, '0')} 10:20:30.456`,
        playedTimeOnConsole: i ** 3,
        size: i / 4,
      })
    })
  })

  it('follows a long row over its overflow pages, to what stands after it too', () => {
    const rows = openSqlite(SMALL).rows(ICONS, ['note', 'size'])
    expect(rows[30]).toEqual({ note: '30 '.repeat(1200), size: 7.5 })
    expect(rows[31]).toEqual({ note: null, size: 7.75 })
  })

  it('gives null for a column that was added later, or that is not there', () => {
    const rows = openSqlite(SMALL).rows(ICONS, ['later', 'never'])
    expect(rows[0]).toEqual({ later: null, never: null })
    expect(rows[39]).toEqual({ later: 7, never: null })
  })

  it('reads every kind of value, on pages of the largest size', () => {
    const rows = openSqlite(LARGE).rows('kinds', ['name', 'v'])
    expect(Object.fromEntries(rows.map((r) => [r.name, r.v]))).toEqual({
      null: null,
      zero: 0,
      one: 1,
      int8: -128,
      int16: 32767,
      int24: -8388608,
      int32: 2147483647,
      int48: -140737488355328,
      int64: Number.MAX_SAFE_INTEGER,
      minus: Number.MIN_SAFE_INTEGER,
      real: -1.5e300,
      empty: '',
      text: 'é世🎮',
      blob: new Uint8Array([0, 0xff, 0x7f]),
      none: new Uint8Array(),
    })
  })

  it('works on a part of a larger buffer', () => {
    const buffer = new Uint8Array(SMALL.length + 3)
    buffer.set(SMALL, 3)
    expect(openSqlite(buffer.subarray(3)).rows('other', ['x'])).toHaveLength(40)
  })

  it('leaves the pages of other tables alone', () => {
    const file = SMALL.slice()
    const db = openSqlite(file)
    const other = JSON.stringify(db.rows('other', ['x', 'y']))
    // The second page is the root of the icons.
    file.fill(0xff, 512, 1024)
    expect(JSON.stringify(openSqlite(file).rows('other', ['x', 'y']))).toBe(other)
    expect(() => openSqlite(file).rows(ICONS, ['titleId'])).toThrow('Not a readable SQLite')
  })

  it('has one clear error for what it cannot read', () => {
    const readable = 'Not a readable SQLite database'
    expect(() => openSqlite(new Uint8Array())).toThrow(readable)
    expect(() => openSqlite(new TextEncoder().encode('<html>'.repeat(200)))).toThrow(readable)
    expect(() => openSqlite(SMALL.subarray(0, 300)), 'cut short').toThrow(readable)
    const half = openSqlite(SMALL.subarray(0, 8192))
    expect(() => half.rows(ICONS, ['titleId']), 'pages are missing').toThrow(readable)
    expect(() => openSqlite(SMALL).rows('plain', ['id']), 'WITHOUT ROWID').toThrow(readable)
    expect(() => openSqlite(SMALL).rows('nowhere', ['id'])).toThrow('There is no table nowhere')
    const utf16 = SMALL.slice()
    utf16[59] = 2
    expect(() => openSqlite(utf16)).toThrow(readable)
  })

  it('does not go round in circles', () => {
    const file = SMALL.slice()
    const view = new DataView(file.buffer)
    expect(file[512], 'the root of the icons lists other pages').toBe(0x05)
    // Its last page is itself.
    view.setUint32(512 + 8, 2)
    expect(() => openSqlite(file).rows(ICONS, ['titleId'])).toThrow('Not a readable SQLite')
  })

  it('ends with rows or with that error, whatever the damage', () => {
    // Always the same damage, so that a failure can be looked into.
    let seed = 1
    const random = (below: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 2 ** 32) * below)
    }
    let read = 0
    for (let round = 0; round < 1500; round++) {
      const file = SMALL.slice()
      for (let i = random(8); i >= 0; i--) file[100 + random(file.length - 100)] = random(256)
      try {
        const db = openSqlite(file)
        for (const t of db.tables) read += db.rows(t.name, t.columns).length
      } catch (e) {
        expect(String(e)).toBe('Error: Not a readable SQLite database')
      }
    }
    expect(read).toBeGreaterThan(0)
  })

  it('finds the columns in whatever way they are written', () => {
    expect(columnsOf('CREATE TABLE t(a)')).toEqual(['a'])
    expect(
      columnsOf(`create table "odd (name" (
        'a''b' TEXT DEFAULT (1 + (2)), -- c, d (
        [e f] VARCHAR(10, 2) REFERENCES g(h, i), /* j, */ \`k\` INT--, l
        , uniqueId INT, PRIMARY KEY (e, k), CHECK (k > 0)) WITHOUT ROWID`),
    ).toEqual(["a'b", 'e f', 'k', 'uniqueId'])
  })
})
