/** JPEG or PNG, the two formats the console can draw. */
export function imageType(b: Uint8Array): 'jpg' | 'png' | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  return null
}

/** Width and height, when `b` is the start of a PNG. */
export function pngSize(b: Uint8Array): [number, number] | null {
  if (imageType(b) !== 'png' || b.length < 24) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return [view.getUint32(16), view.getUint32(20)]
}

/** Width and height, when `b` is a JPEG. */
export function jpegSize(b: Uint8Array): [number, number] | null {
  if (imageType(b) !== 'jpg') return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // A row of parts, each with a marker and its length. A "start of frame" has the size.
  for (let at = 2; at + 9 <= b.length && b[at] === 0xff; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint8(at + 1)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [view.getUint16(at + 7), view.getUint16(at + 5)]
    }
  }
  return null
}

/** Whether a PNG can have a clear background, by how its colours are stored. */
export function isClear(b: Uint8Array): boolean {
  if (imageType(b) !== 'png') return false
  const [colours, palette] = [b[25] ?? 0, 3]
  if (colours !== palette) return colours > palette
  // Its clear colours are listed in a part of their own, before the picture itself.
  const start = String.fromCharCode(...b.subarray(0, 2048))
  return start.includes('tRNS')
}

/** A larger picture takes the console too long to read. */
const MOST_BYTES = 6 << 20
/** The same limit as in `native/shelf/render/src/texture.rs`. */
const MOST_PIXELS_ACROSS = 4096

/**
 * Whether the console can draw this without running out of memory: a small file may
 * unpack to gigabytes.
 */
export function isDrawable(b: Uint8Array): boolean {
  // One whose size cannot be read may be of any size.
  const size = pngSize(b) ?? jpegSize(b) ?? [Number.POSITIVE_INFINITY]
  return b.length <= MOST_BYTES && size.every((n) => n <= MOST_PIXELS_ACROSS)
}
