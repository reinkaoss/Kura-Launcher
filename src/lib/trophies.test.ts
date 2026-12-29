import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { countGrades, countTrophies, readTrophies, type Trophy, trophySet } from './trophies'

/** `[state, grade]` of one trophy, as the file has them. */
type Made = [state: number, grade: number]

/**
 * A TRPTITLE.DAT made the way the console's are: the tables stand in the same
 * order, with records of the same size, and every page has its SHA-256.
 */
function made(trophies: Made[]): Uint8Array {
  const tables = [
    { tag: 0x300, size: 0x480, records: [[0, 0]] },
    { tag: 0x500, size: 0xc0, records: trophies.map(([, grade], id) => [id, grade]) },
    { tag: 0x800, size: 0x50, records: trophies.map(([state], id) => [id, state]) },
  ]
  let end = 0x30 + tables.length * 0x20
  const starts = tables.map(({ size, records }) => {
    const start = end
    end += records.length * (0x10 + size)
    return start
  })
  const stream = Buffer.alloc(Math.ceil(end / 0x400) * 0x400)
  stream.write('T2TD')
  stream.writeUInt32BE(0x10000, 4)
  stream.writeUInt32BE(tables.length, 8)
  tables.forEach(({ tag, size, records }, i) => {
    const start = starts[i] ?? 0
    const entry = [tag, size, 1, records.length, 0, start]
    entry.forEach((n, k) => {
      stream.writeUInt32BE(n, 0x30 + i * 0x20 + k * 4)
    })
    records.forEach(([id = 0, value = 0], r) => {
      const at = start + r * (0x10 + size)
      stream.writeUInt32BE(tag, at)
      stream.writeUInt32BE(size, at + 4)
      stream.writeUInt32BE(id, at + 0x10)
      stream.writeUInt32BE(value, at + 0x14)
    })
  })
  const head = Buffer.alloc(0x40)
  head.write('T2PD')
  head.writeUInt32BE(0x10000, 4)
  head.writeUInt32BE(0x420, 0x0c)
  head.writeUInt32BE(stream.length / 0x400, 0x24)
  const pages: Buffer[] = [head]
  for (let at = 0; at < stream.length; at += 0x400) {
    const page = stream.subarray(at, at + 0x400)
    pages.push(page, createHash('sha256').update(page).digest())
  }
  return new Uint8Array(Buffer.concat(pages))
}

// Earned is 0x11 in a console's file; 0x10 is one that has only been touched.
const GAME: Made[] = [
  [0, 1],
  [0x11, 2],
  [0x10, 2],
  [0x11, 3],
  [0, 3],
  [0x11, 4],
  [0x11, 4],
  [0x10, 4],
  [0, 4],
]

describe('trophies', () => {
  it('finds the set that belongs to a game', () => {
    const bytes = new Uint8Array(0x100).fill(0xd2)
    expect(trophySet(bytes)).toBeNull()
    bytes.set(new TextEncoder().encode('NPWR12345_00\0'), 0x84)
    expect(trophySet(bytes)).toBe('NPWR12345_00')
  })

  it('reads which are earned and of what grade, across pages', () => {
    const list = readTrophies(made(GAME)) ?? []
    expect(list).toHaveLength(9)
    expect(list.filter((t) => t.earned).map((t) => t.id)).toEqual([1, 3, 5, 6])
    expect(list.map((t) => t.grade)[0]).toBe('platinum')
    expect(countTrophies(list)).toEqual({
      earned: 4,
      total: 9,
      platinum: 0,
      gold: 1,
      silver: 1,
      bronze: 2,
      totals: { platinum: 1, gold: 2, silver: 2, bronze: 4 },
    })
    expect(countGrades(list)).toEqual({ platinum: 1, gold: 2, silver: 2, bronze: 4 })
  })

  it('counts nothing it is not sure of', () => {
    expect(countTrophies([])).toBeNull()
    const odd = readTrophies(
      made([
        [0x11, 4],
        [0, 9],
      ]),
    ) as Trophy[]
    expect(odd[1]?.grade).toBeUndefined()
    expect(countGrades(odd), 'one has no grade').toBeNull()
    expect(countTrophies(odd), 'but that one is not earned').toMatchObject({ earned: 1, total: 2 })
    expect(countTrophies(odd)?.totals, 'nobody knows of which grade').toBeUndefined()
    const unsure = readTrophies(made([[0x11, 0]])) as Trophy[]
    expect(unsure).toEqual([{ id: 0, earned: true, grade: undefined }])
    expect(countTrophies(unsure)).toBeNull()
  })

  it('gives nothing for another file, or one that is damaged', () => {
    const file = made(GAME)
    expect(readTrophies(new Uint8Array())).toBeNull()
    expect(readTrophies(new TextEncoder().encode('<html>File not found</html>'))).toBeNull()
    for (const end of [0x20, 0x40, 0x100, 0x460, file.length - 0x420]) {
      expect(readTrophies(file.subarray(0, end)), `cut off at ${end}`).toBeNull()
    }
    const wrong = file.slice()
    wrong[0] = 0x58
    expect(readTrophies(wrong)).toBeNull()
  })

  it('never throws or hangs, whatever the damage', () => {
    let seed = 1
    const random = (below: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 2 ** 32) * below)
    }
    for (let round = 0; round < 2000; round++) {
      const file = made(GAME)
      // The list of tables, where a wrong number does the most harm.
      for (let i = random(4); i >= 0; i--) file[0x40 + random(0x90)] = random(256)
      const list = readTrophies(file)
      if (list) expect(list.length).toBeLessThan(200)
    }
  })
})
