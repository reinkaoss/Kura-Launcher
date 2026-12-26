// Bundles artwork for the games in games.json, so they have it without a network:
//   src/art/<name>-cover.jpg and src/art/<name>-hero.jpg
// The app looks for anything that is missing here by itself, so this is optional.
//
// Cover order: custom/ folder, libretro, TheGamesDB, SteamGridDB. Wide pictures: SteamGridDB.
// Keys come from SGDB_KEY and TGDB_KEY. Pictures already in src/art are kept; delete one to
// look for it again. Uses the macOS sips tool.
import { execFileSync } from 'node:child_process'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { findSystem, system as systemInfo } from '../src/lib/systems.ts'
import { archiveTitle, artName, displayTitle } from '../src/lib/titles.ts'

const { SGDB_KEY, TGDB_KEY } = process.env
const TGDB = { n64: 3, ps4: 4919, ps5: 4980, switch2: 5021 }
const REGIONS = [' (Europe)', ' (USA)', ' (World)', '']

const exists = (path) =>
  access(path).then(
    () => true,
    () => false,
  )

async function download(url) {
  const res = await fetch(url)
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null
}

// Saves as a JPEG no larger than `max` pixels.
async function save(data, name, max) {
  const tmp = `src/art/${name}.tmp`
  const out = `src/art/${name}.jpg`
  await writeFile(tmp, data)
  execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', String(max), tmp, '--out', out], {
    stdio: 'ignore',
  })
  await rm(tmp)
  return out
}

function ratioOf(file) {
  const info = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]).toString()
  const size = (key) => Number(info.match(new RegExp(`${key}: (\\d+)`))[1])
  return size('pixelWidth') / size('pixelHeight')
}

async function fromCustom(name) {
  for (const ext of ['jpg', 'png']) {
    const path = `custom/${name}.${ext}`
    if (await exists(path)) return readFile(path)
  }
  return null
}

async function fromLibretro(id, name) {
  const folder = systemInfo(id).libretro
  if (!folder) return null
  for (const region of REGIONS) {
    const file = encodeURIComponent(archiveTitle(name) + region)
    const data = await download(
      `https://raw.githubusercontent.com/libretro-thumbnails/${folder.replaceAll(' ', '_')}/master/Named_Boxarts/${file}.png`,
    )
    if (data) return data
  }
  return null
}

async function fromTgdb(id, name) {
  if (!TGDB_KEY || !TGDB[id]) return null
  const query = new URLSearchParams({
    apikey: TGDB_KEY,
    name: displayTitle(name),
    include: 'boxart',
    'filter[platform]': TGDB[id],
  })
  const res = await fetch(`https://api.thegamesdb.net/v1/Games/ByGameName?${query}`)
  if (!res.ok) return null
  const json = await res.json()
  const game = json.data?.games?.[0]?.id
  const front = json.include?.boxart?.data?.[game]?.find((art) => art.side === 'front')
  return front ? download(json.include.boxart.base_url.original + front.filename) : null
}

async function sgdb(path) {
  if (!SGDB_KEY) return []
  const res = await fetch(`https://www.steamgriddb.com/api/v2${path}`, {
    headers: { Authorization: `Bearer ${SGDB_KEY}` },
  })
  return res.ok ? (await res.json()).data : []
}

async function fromSgdb(name, path) {
  const [match] = await sgdb(`/search/autocomplete/${encodeURIComponent(displayTitle(name))}`)
  const [item] = match ? await sgdb(path(match.id)) : []
  return item ? download(item.url) : null
}

const STATIC = 'types=static&mimes=image/png,image/jpeg'

async function cover(id, name, file) {
  const own = await fromCustom(name)
  if (own) {
    await save(own, file, 900)
    return 'custom'
  }
  for (const [source, find] of [
    ['libretro', fromLibretro],
    ['thegamesdb', fromTgdb],
  ]) {
    const data = await find(id, name)
    if (!data) continue
    const out = await save(data, file, 900)
    // Square digital art is not a box scan.
    if (id === 'n64' || ratioOf(out) <= 0.82) return source
    await rm(out)
  }
  const data = await fromSgdb(name, (g) => `/grids/game/${g}?dimensions=600x900&${STATIC}`)
  if (!data) return 'none'
  await save(data, file, 900)
  return 'steamgriddb'
}

await mkdir('src/art', { recursive: true })
const collection = JSON.parse(await readFile('games.json', 'utf8'))
for (const [label, games] of Object.entries(collection)) {
  const id = findSystem(label) ?? 'other'
  for (const { name } of games) {
    const file = `${artName(id, name)}`
    const found = (await exists(`src/art/${file}-cover.jpg`))
      ? 'kept'
      : await cover(id, name, `${file}-cover`)
    let wide = 'kept'
    if (!(await exists(`src/art/${file}-hero.jpg`))) {
      const data = await fromSgdb(name, (g) => `/heroes/game/${g}?${STATIC}`)
      if (data) await save(data, `${file}-hero`, 1920)
      wide = data ? 'steamgriddb' : 'none'
    }
    console.log(`${label}: ${displayTitle(name)}: cover ${found}, wide picture ${wide}`)
  }
}
