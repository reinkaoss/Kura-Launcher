import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { type FileEntry, inside, location } from '../lib/game-files'
import { mounters, savedInstalled } from './console'
import { folderBody, http, safePath } from './gate'

const timeoutMs = 1600
const value = z.number().int().nonnegative().optional().catch(undefined)
const mount = z.object({
  path: z.string(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  truncated: z.boolean(),
  entries: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      directory: z.boolean(),
      size_bytes: value,
    }),
  ),
})
const web = z.array(z.object({ name: z.string(), mode: z.string(), size: value, mtime: value }))
type Page = { entries: FileEntry[]; next?: number; replace?: boolean }
function child(path: string, name: string) {
  return name.length > 0 && !name.includes('/') && safePath(inside(path, name))
}
async function readPage(path: string, offset: number): Promise<Page | null> {
  const body = folderBody(path, offset)
  for (const base of await mounters()) {
    try {
      const res = await http.request({
        url: `${base}/files`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        timeoutMs,
      })
      if (res.status !== 200) continue
      const page = mount.parse(JSON.parse(new TextDecoder().decode(res.body)))
      if (page.path !== path || page.offset !== offset || (page.truncated && !page.entries.length))
        continue
      const entries: FileEntry[] = page.entries
        .filter((e) => child(path, e.name) && e.path === inside(path, e.name))
        .map((e) => ({
          name: e.name,
          kind: e.directory ? 'folder' : 'file',
          size: e.directory ? undefined : e.size_bytes,
        }))
      return { entries, next: page.truncated ? offset + page.limit : undefined }
    } catch {
      /* The other address may still work. */
    }
  }
  // websrv has no pagination. Never append its entire listing to a partial result.
  try {
    const encoded = path
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/')
    const url = `http://127.0.0.1:8080/fs${encoded === '/' ? '' : encoded}/?fmt=json`
    const res = await http.request({ url, timeoutMs })
    if (res.status !== 200) return null
    const rows = web.parse(JSON.parse(new TextDecoder().decode(res.body)))
    const entries: FileEntry[] = []
    for (const e of rows) {
      if (!child(path, e.name)) continue
      const type = e.mode[0]
      if (type !== 'd' && type !== 'm' && type !== '-' && type !== 'l') continue
      const kind = type === '-' ? 'file' : type === 'l' ? 'link' : 'folder'
      entries.push({
        name: e.name,
        kind,
        size: kind === 'folder' ? undefined : e.size,
        modified: e.mtime,
      })
    }
    return { entries, replace: offset > 0 }
  } catch {
    return null
  }
}

// Only descend into directories the service actually listed for this title.
// The client never supplies a URL, a parent or a path to an arbitrary file.
let rootKey = ''
const folders = new Set<string>()
const input = z.object({
  titleId: z.string(),
  path: z.string(),
  offset: z.number().int().nonnegative(),
})
export async function folderPage({
  titleId,
  path,
  offset,
}: z.infer<typeof input>): Promise<Page | null> {
  if (!safePath(path)) return null
  const game = (await savedInstalled()).find((g) => g.titleId === titleId)
  if (!game?.path || !safePath(game.path)) return null
  const root = location(game.path).folder
  const key = JSON.stringify([titleId, root])
  if (path === root && !offset) {
    rootKey = key
    folders.clear()
    folders.add(root)
  }
  if (key !== rootKey || !folders.has(path)) return null
  const page = await readPage(path, offset)
  if (page && key === rootKey) {
    for (const entry of page.entries)
      if (entry.kind === 'folder') folders.add(inside(path, entry.name))
  }
  return page
}

export const listGameFolder = createServerFn({ method: 'POST' })
  .validator(input)
  .handler(({ data }) => folderPage(data))
