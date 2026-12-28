import collection from '../../games.json'
import type { FindArt, Listed } from './games'
import { findSystem } from './systems'

/** `games.json`: the games you own, by system. While it is empty, the desktop preview has samples. */
export const LISTED: Listed[] = Object.entries(
  collection as Record<string, { name: string; about?: string }[]>,
).flatMap(([label, games]) => {
  const system = findSystem(label) ?? 'other'
  return games.map((g) => ({ ...g, system }))
})

// Filled by `pnpm art`; empty in a fresh clone, where every case gets a printed title.
const files = import.meta.glob<string>('../art/*.jpg', {
  eager: true,
  import: 'default',
  query: '?url',
})
const art = new Map(
  Object.entries(files).map(([path, url]) => [path.replace(/^.*\/|\.jpg$/g, ''), url]),
)

export const findArt: FindArt = (name) => art.get(name)
