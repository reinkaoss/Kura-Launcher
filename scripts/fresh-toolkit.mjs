// Makes the files of the toolkit that `patches/` changes new. pnpm gives them the time at which
// they were first changed on this computer. Cargo goes by that time: after a build without the
// changes it would leave them out, and not say so.

import { existsSync, readdirSync, readFileSync, utimesSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const now = new Date()

for (const name of readdirSync(new URL('patches/', root))) {
  // `@scope__name@version.patch`
  const pkg = name.slice(0, name.lastIndexOf('@')).replace('__', '/')
  const patch = readFileSync(new URL(`patches/${name}`, root), 'utf8')
  for (const [, path] of patch.matchAll(/^\+\+\+ b\/(.+)$/gm)) {
    const file = new URL(`node_modules/${pkg}/${path}`, root)
    if (existsSync(file)) utimesSync(file, now, now)
  }
}
