import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

/** The toolkit has beeps of its own, which are nothing like those of the console. */
it('makes no sound of its own', () => {
  expect(readFileSync('prosperokit.config.ts', 'utf8')).toMatch(/uiSounds: false/)
  const noisy = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))
    .filter((name) => /playBuiltin|\baudio\b/.test(readFileSync(join('src', name), 'utf8')))
  expect(noisy).toEqual([])
})
