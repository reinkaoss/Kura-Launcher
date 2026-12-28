export interface FileEntry {
  name: string
  kind: 'folder' | 'file' | 'link'
  size?: number
  modified?: number
}

/** The files that hold a whole game: an image that is mounted, or a package. */
const CONTAINER = /\.(?:exfat|ffpkg|ffpfsc?|pkg)$/i

export function location(path: string) {
  const slash = path.lastIndexOf('/')
  const name = path.slice(slash + 1)
  return CONTAINER.test(name)
    ? { folder: path.slice(0, slash) || '/', selected: name }
    : { folder: path, selected: undefined }
}

export const inside = (folder: string, name: string) =>
  folder === '/' ? `/${name}` : `${folder}/${name}`

export function byName(a: FileEntry, b: FileEntry) {
  const folders = Number(b.kind === 'folder') - Number(a.kind === 'folder')
  return (
    folders ||
    a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
    a.name.localeCompare(b.name)
  )
}

export function fileSize(bytes?: number) {
  if (bytes === undefined) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let n = bytes,
    i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`
}
