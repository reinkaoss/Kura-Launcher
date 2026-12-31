/** The release this is, as it is named on the release page. A test holds it to `package.json`. */
export const VERSION = '0.0.1'

const parts = (version: string) =>
  /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim())?.slice(1).map(Number)

/** Whether `latest`, the tag of a release, is a later one than `mine`. Anything else is not. */
export function isNewer(latest: string, mine: string = VERSION): boolean {
  const a = parts(latest)
  const b = parts(mine)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    const [is, was] = [a[i] ?? 0, b[i] ?? 0]
    if (is !== was) return is > was
  }
  return false
}
