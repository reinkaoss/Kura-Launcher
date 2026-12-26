// Cover order: custom/ folder, libretro, TheGamesDB, SteamGridDB, then a titled blank case
import { execFileSync } from 'node:child_process'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'

const { SGDB_KEY, TGDB_KEY } = process.env
const LIBRETRO = { N64: 'Nintendo - Nintendo 64', PS4: 'Sony - PlayStation 4' }
const TGDB = { N64: 3, PS4: 4919, PS5: 4980, 'Switch 2': 5021 }

const exists = (path) => access(path).then(() => true, () => false)

async function download(url) {
  const res = await fetch(url)
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null
}

// Saves as a JPEG no larger than max pixels (uses the macOS sips tool)
async function save(data, name, max) {
  const tmp = `src/art/${name}.tmp`
  const out = `src/art/${name}.jpg`
  await writeFile(tmp, data)
  execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', String(max), tmp, '--out', out], { stdio: 'ignore' })
  await rm(tmp)
  return `${name}.jpg`
}

// Width divided by height, so each card matches its box
function ratioOf(file) {
  const info = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', `src/art/${file}`]).toString()
  const size = (key) => Number(info.match(new RegExp(`${key}: (\\d+)`))[1])
  return (size('pixelWidth') / size('pixelHeight')).toFixed(4)
}

async function fromCustom(name) {
  for (const ext of ['jpg', 'png']) {
    const path = `custom/${name}.${ext}`
    if (await exists(path)) return readFile(path)
  }
  return null
}

async function fromLibretro(system, name) {
  if (!LIBRETRO[system]) return null
  const safe = name.replace(/[&*/:`<>?\\|"]/g, '_')
  for (const region of [' (Europe)', ' (USA)', ' (World)', '']) {
    const url = `https://raw.githubusercontent.com/libretro-thumbnails/${LIBRETRO[system].replaceAll(' ', '_')}/master/Named_Boxarts/${encodeURIComponent(safe + region)}.png`
    const data = await download(url)
    if (data) return data
  }
  return null
}

async function fromTgdb(system, name) {
  if (!TGDB_KEY || !TGDB[system]) return null
  const query = new URLSearchParams({ apikey: TGDB_KEY, name, include: 'boxart', 'filter[platform]': TGDB[system] })
  const res = await fetch(`https://api.thegamesdb.net/v1/Games/ByGameName?${query}`)
  if (!res.ok) return null
  const json = await res.json()
  const id = json.data?.games?.[0]?.id
  const front = json.include?.boxart?.data?.[id]?.find((art) => art.side === 'front')
  return front ? download(json.include.boxart.base_url.original + front.filename) : null
}

async function sgdb(path) {
  if (!SGDB_KEY) return []
  const res = await fetch(`https://www.steamgriddb.com/api/v2${path}`, { headers: { Authorization: `Bearer ${SGDB_KEY}` } })
  return res.ok ? (await res.json()).data : []
}

await rm('src/art', { recursive: true, force: true })
await mkdir('src/art', { recursive: true })
const library = JSON.parse(await readFile('games.json', 'utf8'))
const imports = []
const rows = []
let n = 0

for (const [system, games] of Object.entries(library)) {
  const entries = []
  for (const game of games) {
    const id = `g${n++}`
    const [match] = await sgdb(`/search/autocomplete/${encodeURIComponent(game.name)}`)
    const first = async (path) => {
      const [item] = match ? await sgdb(`/${path}`) : []
      return item ? download(item.url) : null
    }

    let source = 'custom'
    let data = await fromCustom(game.name)
    if (!data) { source = 'libretro'; data = await fromLibretro(system, game.name) }
    if (!data) { source = 'thegamesdb'; data = await fromTgdb(system, game.name) }
    // Square digital art isn't a box scan (your own custom/ art is always kept)
    if (data && source !== 'custom' && system !== 'N64') {
      const probe = await save(data, `${id}-probe`, 900)
      if (Number(ratioOf(probe)) > 0.82) data = null
      await rm(`src/art/${probe}`)
    }
    const retail = Boolean(data)
    if (!data) {
      source = 'steamgriddb'
      data = await first(`grids/game/${match?.id}?dimensions=600x900&types=static&mimes=image/png,image/jpeg`)
    }
    const cover = data ? await save(data, `${id}-cover`, 900) : null
    const heroData = await first(`heroes/game/${match?.id}?types=static&mimes=image/png,image/jpeg`)
    const hero = heroData ? await save(heroData, `${id}-hero`, 1920) : null

    console.log(`${system}: ${game.name} -> ${data ? source : 'no art'}`)
    if (cover) imports.push(`import ${id}c from './art/${cover}'`)
    if (hero) imports.push(`import ${id}h from './art/${hero}'`)
    entries.push(`{ name: ${JSON.stringify(game.name)}, about: ${JSON.stringify(game.about ?? '')}, retail: ${retail}, ratio: ${cover ? ratioOf(cover) : 0.6667}, cover: ${cover ? `${id}c` : 'null'}, hero: ${hero ? `${id}h` : 'null'} }`)
  }
  rows.push(`  { title: ${JSON.stringify(system)}, games: [\n    ${entries.join(',\n    ')},\n  ] },`)
}

await writeFile('src/library.ts', `${imports.join('\n')}\n\nexport const ROWS = [\n${rows.join('\n')}\n]\n`)
console.log('Done')
