// Writes src/server/archive-names.json: what libretro's archive calls the boxes and logos that
// its usual way of naming files does not lead to.
//
//   node scripts/archive-names.mjs
//
// Most files are named after the title and one region, which src/server/covers.ts tries by
// itself. This is the rest: "Sonic Adventure (USA) (En,Ja,Fr,De,Es)". Only names are kept.
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { SYSTEM_IDS, system } from '../src/lib/systems.ts'
import { gameKey, REGIONS } from '../src/lib/titles.ts'

const run = promisify(execFile)
const OUT = new URL('../src/server/archive-names.json', import.meta.url)
const KINDS = ['Named_Boxarts', 'Named_Logos']

/** Not the game as it was sold, or a later disc of it. */
const OTHER =
  /\([^)]*\b(Beta|Proto|Demo|Pirate|Unl|Aftermarket|Sample|Kiosk|Program|Test|Bootleg|Homebrew|Virtual Console|Disc [2-9])\b|\[|Hack/i
/** Where it was sold, the most wanted first. */
const SOLD = [/USA/, /Europe|UK/, /World|Australia|\bEn\b/]
const rank = (ending) => SOLD.findIndex((place) => place.test(ending))

/** The names of all files of one system, by kind. Asks for no pictures. */
async function list(folder, id) {
  const repo = join(folder, `${id}.git`)
  const url = `https://github.com/libretro-thumbnails/${system(id).libretro.replaceAll(' ', '_')}`
  await run('git', ['clone', '-q', '--bare', '--depth', '1', '--filter=blob:none', url, repo])
  const git = ['-C', repo, 'ls-tree', '-r', '-z', '--name-only', 'HEAD', ...KINDS]
  const { stdout } = await run('git', git, { maxBuffer: 1 << 26 })
  const paths = stdout.split('\0').filter((path) => path.endsWith('.png'))
  return KINDS.map((kind) =>
    paths
      .filter((path) => path.startsWith(`${kind}/`))
      .map((path) => path.slice(kind.length + 1, -4)),
  )
}

/** The titles by how their file's name ends, without those that are found anyway. */
function unusual(names) {
  const endings = new Map()
  for (const name of names) {
    const [, title, ending = ''] = /^(.*?)( \(.*)?$/.exec(name)
    if (OTHER.test(name) || rank(ending) < 0) continue
    endings.set(title, [...(endings.get(title) ?? []), ending])
  }
  const all = new Set(names)
  const taken = new Set()
  const byEnding = {}
  for (const [title, own] of endings) {
    const key = gameKey(title)
    if (!key || taken.has(key) || REGIONS.some((region) => all.has(title + region))) continue
    taken.add(key)
    const [ending] = own.sort((a, b) => rank(a) - rank(b) || a.length - b.length)
    byEnding[ending] = [...(byEnding[ending] ?? []), title]
  }
  return Object.fromEntries(
    Object.entries(byEnding)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([ending, titles]) => [ending, titles.sort().join('|')]),
  )
}

const folder = await mkdtemp(join(tmpdir(), 'archive-'))
try {
  const ids = SYSTEM_IDS.filter((id) => system(id).libretro)
  const index = {}
  for (let i = 0; i < ids.length; i += 4) {
    const some = ids.slice(i, i + 4)
    const lists = await Promise.all(some.map((id) => list(folder, id)))
    for (const [at, id] of some.entries()) {
      const [boxes, logos] = lists[at].map(unusual)
      index[id] = { boxes, logos }
    }
  }
  await writeFile(OUT, `${JSON.stringify(index, null, 2)}\n`)
} finally {
  await rm(folder, { recursive: true })
}
