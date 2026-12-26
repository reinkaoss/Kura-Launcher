/**
 * Reads tables out of a SQLite database held in memory. Only what the console's
 * own databases need: ordinary tables with UTF-8 text. It never writes, and does
 * not look at the pages of other tables.
 *
 * The file may be damaged, or read while the console was writing it. So every
 * page of a table is visited once at most, no row may be longer than what is left
 * of the file, and whatever does not add up ends in one and the same error.
 *
 * The format: https://www.sqlite.org/fileformat2.html
 */

export type SqlValue = string | number | Uint8Array | null

export interface SqliteTable {
  name: string
  columns: string[]
}

export interface Sqlite {
  tables: SqliteTable[]
  /**
   * Every row of a table, by the names asked for. A column the table does not
   * have is `null`, and so is an INTEGER PRIMARY KEY, which SQLite keeps elsewhere.
   */
  rows<C extends string>(table: string, columns: readonly C[]): Record<C, SqlValue>[]
}

interface Cell {
  size: number
  /** The row as it is stored, of which at least the first `want` bytes are filled in. */
  read(want: number): Uint8Array
}

const MAGIC = 'SQLite format 3\0'
const UTF8 = 1
/** The two kinds of page in a table: one lists other pages, the other holds rows. */
const INTERIOR = 0x05
const LEAF = 0x0d

const decoder = new TextDecoder()

/** Reading past the end throws as well, and means the same to whoever asked. */
function checked<T>(run: () => T): T {
  try {
    return run()
  } catch (cause) {
    throw new Error('Not a readable SQLite database', { cause })
  }
}

/** A whole number of one to nine bytes, and where the next thing starts. */
function varint(b: Uint8Array, at: number): [value: number, next: number] {
  let value = 0
  for (let i = 0; ; i++) {
    const byte = b[at + i]
    if (byte === undefined) throw new Error('A number is cut short')
    if (i === 8) return [value * 256 + byte, at + 9]
    value = value * 128 + (byte & 0x7f)
    if (byte < 0x80) return [value, at + i + 1]
  }
}

/** How many bytes a value takes, by its type; from 12 on the type says so itself. */
const SIZES = [0, 1, 2, 3, 4, 6, 8, 8, 0, 0]

function sizeOf(type: number): number {
  const size = type < 12 ? SIZES[type] : Math.floor((type - 12) / 2)
  if (size === undefined) throw new Error(`No value has the type ${type}`)
  return size
}

function decode(type: number, b: Uint8Array): SqlValue {
  if (type === 0) return null
  if (type >= 12) return type % 2 ? decoder.decode(b) : b.slice()
  // The types 8 and 9 are the numbers 0 and 1.
  if (type >= 8) return type - 8
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (type === 7) return view.getFloat64(0)
  let value = view.getInt8(0)
  for (const byte of b.subarray(1)) value = value * 256 + byte
  return value
}

/** Comments, quoted names and texts, words, and the signs that part them. */
const TOKEN =
  /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|(?:(?!--|\/\*)[^\s(),'"`[\]])+|[(),]/g

/** The columns in a CREATE TABLE statement, in the order their values are stored. */
export function columnsOf(sql: string): string[] {
  const columns: string[] = []
  let depth = 0
  let first = false
  for (const [token] of sql.matchAll(TOKEN)) {
    if (/^(--|\/\*)/.test(token)) continue
    if (first) {
      // Rules for the whole table come after the last column.
      if (/^(constraint|primary|unique|check|foreign)$/i.test(token)) break
      const quote = token.charAt(0)
      columns.push(
        '\'"`'.includes(quote)
          ? token.slice(1, -1).replaceAll(quote + quote, quote)
          : token.replace(/^\[|\]$/g, ''),
      )
    }
    if (token === '(') depth++
    else if (token === ')') depth--
    first = depth === 1 && (token === ',' || token === '(')
  }
  return columns
}

export function openSqlite(file: Uint8Array): Sqlite {
  const { pageSize, usable } = checked(() => {
    const head = new DataView(file.buffer, file.byteOffset, file.byteLength)
    if (decoder.decode(file.subarray(0, 16)) !== MAGIC) throw new Error('Another kind of file')
    if (head.getUint32(56) !== UTF8) throw new Error('Its text is not UTF-8')
    const size = head.getUint16(16)
    // The largest size does not fit in its two bytes.
    const pageSize = size === 1 ? 65536 : size
    const usable = pageSize - head.getUint8(20)
    if (pageSize < 512 || usable < 480) throw new Error('Its pages are too small')
    return { pageSize, usable }
  })

  function pageAt(number: number): Uint8Array {
    const start = (number - 1) * pageSize
    if (number < 1 || start + pageSize > file.length) throw new Error(`There is no page ${number}`)
    return file.subarray(start, start + pageSize)
  }
  const viewOf = (page: Uint8Array) => new DataView(page.buffer, page.byteOffset, pageSize)

  /** A row of `size` bytes from `at` on. What its page has no room for is on a chain of others. */
  function cellAt(page: Uint8Array, at: number, size: number): Cell {
    let have = size
    if (size > usable - 35) {
      const least = Math.floor(((usable - 12) * 32) / 255) - 23
      const wanted = least + ((size - least) % (usable - 4))
      have = wanted > usable - 35 ? least : wanted
    }
    if (at + have > usable) throw new Error('A row runs off its page')
    let bytes = page.subarray(at, at + have)
    let next = have < size ? viewOf(page).getUint32(at + have) : 0
    const read = (want: number) => {
      if (want > size) throw new Error('A row is shorter than it says')
      if (want > bytes.length) {
        const whole = new Uint8Array(size)
        whole.set(bytes)
        bytes = whole
      }
      while (have < want) {
        const more = pageAt(next)
        const part = more.subarray(4, 4 + Math.min(usable - 4, size - have))
        bytes.set(part, have)
        have += part.length
        next = viewOf(more).getUint32(0)
      }
      return bytes
    }
    return { size, read }
  }

  /** The rows of the table that starts on page `root`. */
  function* cellsOf(root: number): Generator<Cell> {
    const pages = [root]
    const seen = new Set(pages)
    const visit = (number: number) => {
      if (seen.has(number)) throw new Error(`Page ${number} is there twice`)
      seen.add(number)
      pages.push(number)
    }
    let left = file.length
    // The list grows on the way. Pages with rows are all equally deep, so they stay in order.
    for (const number of pages) {
      const page = pageAt(number)
      const view = viewOf(page)
      // The first page starts with the head of the file.
      const head = number === 1 ? 100 : 0
      const kind = page[head]
      if (kind !== LEAF && kind !== INTERIOR) throw new Error(`Page ${number} is not of a table`)
      const count = view.getUint16(head + 3)
      const list = head + (kind === LEAF ? 8 : 12)
      for (let i = 0; i < count; i++) {
        const at = view.getUint16(list + i * 2)
        if (kind === INTERIOR) {
          visit(view.getUint32(at))
          continue
        }
        const [size, afterSize] = varint(page, at)
        const [, afterRowId] = varint(page, afterSize)
        left -= size
        if (left < 0) throw new Error('The rows are longer than the file')
        yield cellAt(page, afterRowId, size)
      }
      if (kind === INTERIOR) visit(view.getUint32(head + 8))
    }
  }

  /** The values at the places asked for. A row from before a column was added ends early. */
  function valuesOf(cell: Cell, places: number[]): SqlValue[] {
    const [headSize, start] = varint(cell.read(Math.min(9, cell.size)), 0)
    const head = cell.read(headSize)
    const last = Math.max(...places)
    const values: SqlValue[] = places.map(() => null)
    let at = headSize
    for (let place = 0, next = start; place <= last && next < headSize; place++) {
      const [type, after] = varint(head, next)
      const end = at + sizeOf(type)
      places.forEach((wanted, i) => {
        if (wanted === place) values[i] = decode(type, cell.read(end).subarray(at, end))
      })
      at = end
      next = after
    }
    return values
  }

  const tables = checked(() =>
    // The first page is the table of tables: type, name, tbl_name, rootpage, sql.
    Array.from(cellsOf(1), (cell) => valuesOf(cell, [0, 1, 3, 4])).flatMap(
      ([type, name, root, sql]) =>
        type === 'table' && typeof name === 'string' && typeof sql === 'string' && root
          ? [{ name, root: Number(root), columns: columnsOf(sql) }]
          : [],
    ),
  )

  return {
    tables: tables.map(({ name, columns }) => ({ name, columns })),
    rows<C extends string>(name: string, columns: readonly C[]) {
      const table = tables.find((t) => t.name === name)
      if (!table) throw new Error(`There is no table ${name}`)
      const places = columns.map((c) => table.columns.indexOf(c))
      return checked(() =>
        Array.from(cellsOf(table.root), (cell) => {
          const values = valuesOf(cell, places)
          return Object.fromEntries(columns.map((c, i) => [c, values[i] ?? null])) as Record<
            C,
            SqlValue
          >
        }),
      )
    },
  }
}
