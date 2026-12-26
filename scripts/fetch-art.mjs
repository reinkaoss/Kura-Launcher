// Downloads cover and background art from SteamGridDB, then writes src/library.ts
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const KEY = process.env.SGDB_KEY
if (!KEY) throw new Error('Set SGDB_KEY first')

async function api(path) {
  const res = await fetch(`https://www.steamgriddb.com/api/v2${path}`, {
    headers: { Authorization: `Bearer ${KEY}` },
  })
  if (!res.ok) throw new Error(`${res.status} on ${path}`)
  return (await res.json()).data
}

async function save(item, base) {
  if (!item) return null
  const file = `${base}.${item.url.split('.').pop()}`
  const res = await fetch(item.url)
  if (!res.ok) throw new Error(`Download failed: ${item.url}`)
  await writeFile(`src/art/${file}`, Buffer.from(await res.arrayBuffer()))
  return file
}

await mkdir('src/art', { recursive: true })
const library = JSON.parse(await readFile('games.json', 'utf8'))
const imports = []
const rows = []
let n = 0
const types = 'types=static&mimes=image/png,image/jpeg'

for (const [title, games] of Object.entries(library)) {
  const entries = []
  for (const game of games) {
    const [match] = await api(`/search/autocomplete/${encodeURIComponent(game.name)}`)
    if (!match) { console.warn(`Not found: ${game.name}`); continue }
    console.log(`${game.name} -> ${match.name}`)
    const id = `g${n++}`
    const cover = await save((await api(`/grids/game/${match.id}?dimensions=600x900&${types}`))[0], `${id}-cover`)
    const hero = await save((await api(`/heroes/game/${match.id}?${types}`))[0], `${id}-hero`)
    if (!cover) { console.warn(`No cover: ${game.name}`); continue }
    imports.push(`import ${id}c from './art/${cover}'`)
    if (hero) imports.push(`import ${id}h from './art/${hero}'`)
    entries.push(`{ name: ${JSON.stringify(game.name)}, about: ${JSON.stringify(game.about)}, cover: ${id}c, hero: ${hero ? `${id}h` : 'null'} }`)
  }
  rows.push(`  { title: ${JSON.stringify(title)}, games: [\n    ${entries.join(',\n    ')},\n  ] },`)
}

await writeFile('src/library.ts', `${imports.join('\n')}\n\nexport const ROWS = [\n${rows.join('\n')}\n]\n`)
console.log('Done')
