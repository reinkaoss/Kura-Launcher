// Writes src/server/box-scans.json: where to find a scan of the printed box of a game.
//
//   node scripts/box-scans.mjs
//
// Only titles and paths are kept. Nobody states the terms the pictures may be passed on under,
// so they never go into this repository: the app downloads the ones it needs. The paths are tied
// to one commit, so what the app downloads cannot change behind our back.
import { writeFile } from 'node:fs/promises'
import { gameKey } from '../src/lib/titles.ts'

const OWNER = 'HarshitMaan'
/** The systems libretro has no box scans of, or few, under the same names as in systems.ts. */
const REPOS = {
  'vgs-covers-playstation-other': ['ps5', 'ps4'],
  'vgs-covers-nintendo': ['switch', 'switch2'],
}
const PATH = /^[a-z0-9]\/[a-z0-9-]+\/front\.[a-z0-9.-]+\.(jpg|png)$/
const OUT = new URL('../src/server/box-scans.json', import.meta.url)

async function get(url, headers) {
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`Answered ${res.status}: ${url}`)
  return res
}

const index = {}
for (const [repo, systems] of Object.entries(REPOS)) {
  const latest = await get(`https://api.github.com/repos/${OWNER}/${repo}/commits/HEAD`, {
    Accept: 'application/vnd.github.sha',
  })
  const commit = (await latest.text()).trim()
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Not a commit: ${commit}`)
  const root = `https://raw.githubusercontent.com/${OWNER}/${repo}/${commit}`
  const { games } = await (await get(`${root}/index.json`)).json()

  for (const id of systems) {
    const folder = `art/${id}/`
    const here = games.filter((g) => g.platform_slug === id && g.covers.front?.startsWith(folder))
    const covers = {}
    const seen = new Set()
    const add = (title, front) => {
      const path = front.slice(folder.length)
      const key = gameKey(title)
      if (!key || seen.has(key) || !PATH.test(path)) return
      seen.add(key)
      covers[title.trim()] = path
    }
    // Every game's own title first: another game's second title must not take its place.
    for (const g of here) add(g.title, g.covers.front)
    for (const g of here) for (const title of g.alt_titles) add(title, g.covers.front)
    index[id] = { from: `${root}/${folder}`, covers }
    console.log(`${id}: ${here.length} games, ${seen.size} titles`)
  }
}
await writeFile(OUT, `${JSON.stringify(index, null, 2)}\n`)
