import type { Grades, Trophies } from './stats'

/** One trophy of a game. */
export interface Trophy {
  id: number
  earned: boolean
  /** Left out when the file does not say. */
  grade?: keyof Grades
}

/** Which set of trophies belongs to a game, `NPWR12345_00`, from its `npbind.dat`. */
export function trophySet(npbind: Uint8Array): string | null {
  // Whatever is not text in there cannot be taken for a part of the number.
  return /NPWR\d{5}_\d{2}/.exec(new TextDecoder().decode(npbind))?.[0] ?? null
}

/*
 * What a player has earned is in TRPTITLE.DAT, all of it big-endian. The file is
 * a head and then pages, each followed by its SHA-256. The pages without those
 * are one stream: a list of tables, and in each table one record per trophy.
 */
const HEAD = 0x40
const PAGE = 0x400
const PAGE_AND_HASH = 0x420
const FILE_MAGIC = 0x54325044 // T2PD
const STREAM_MAGIC = 0x54325444 // T2TD
const TABLES = 0x30
const TABLE_ENTRY = 0x20
const RECORD_HEAD = 0x10

/** For each trophy its grade, 1 to 4. */
const GRADE = 0x500
const GRADES = [undefined, 'platinum', 'gold', 'silver', 'bronze'] as const
/** For each trophy its state, where the lowest bit is set once it is earned. */
const STATE = 0x800

function streamOf(file: Uint8Array): DataView | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (view.getUint32(0) !== FILE_MAGIC || view.getUint32(0x0c) !== PAGE_AND_HASH) return null
  const pages = Math.floor((file.length - HEAD) / PAGE_AND_HASH)
  const data = new Uint8Array(pages * PAGE)
  for (let i = 0; i < pages; i++) {
    const start = HEAD + i * PAGE_AND_HASH
    data.set(file.subarray(start, start + PAGE), i * PAGE)
  }
  const stream = new DataView(data.buffer)
  return stream.getUint32(0) === STREAM_MAGIC ? stream : null
}

/** What one table says about each trophy, by its number; `null` when that cannot be read. */
function readTable(stream: DataView, tag: number): Map<number, number> | null {
  const tables = stream.getUint32(0x08)
  for (let i = 0; i < tables; i++) {
    const entry = TABLES + i * TABLE_ENTRY
    if (stream.getUint32(entry) !== tag) continue
    const size = stream.getUint32(entry + 0x04)
    const count = stream.getUint32(entry + 0x0c)
    // Eight bytes, of which a file this small never needs the first four.
    const start = stream.getUint32(entry + 0x14)
    const stride = Math.ceil((RECORD_HEAD + size) / 16) * 16
    if (size < 8 || start + count * stride > stream.byteLength) return null
    const found = new Map<number, number>()
    for (let at = start; at < start + count * stride; at += stride) {
      if (stream.getUint32(at) !== tag) return null
      found.set(stream.getUint32(at + RECORD_HEAD), stream.getUint32(at + RECORD_HEAD + 4))
    }
    return found
  }
  return null
}

/** Every trophy in a TRPTITLE.DAT; `null` when it is another kind of file, or damaged. */
export function readTrophies(file: Uint8Array): Trophy[] | null {
  try {
    const stream = streamOf(file)
    const states = stream && readTable(stream, STATE)
    if (!states) return null
    const grades = readTable(stream, GRADE)
    return Array.from(states, ([id, state]) => ({
      id,
      earned: (state & 1) === 1,
      grade: GRADES[grades?.get(id) ?? 0],
    }))
  } catch {
    // Reading past the end throws: the file is cut short.
    return null
  }
}

/** How many there are of each grade; `null` when the grade of one is not known. */
export function countGrades(trophies: Trophy[]): Grades | null {
  const grades: Grades = { platinum: 0, gold: 0, silver: 0, bronze: 0 }
  for (const { grade } of trophies) {
    if (!grade) return null
    grades[grade]++
  }
  return grades
}

/** What the shelf shows of them; `null` when there is nothing certain to show. */
export function countTrophies(trophies: Trophy[]): Trophies | null {
  const earned = trophies.filter((t) => t.earned)
  const grades = countGrades(earned)
  if (!trophies.length || !grades) return null
  const totals = countGrades(trophies) ?? undefined
  return { earned: earned.length, total: trophies.length, ...grades, ...(totals && { totals }) }
}
