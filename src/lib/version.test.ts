import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { isNewer, VERSION } from './version'

it('is the version of the package, which the release is named after', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  expect(VERSION).toBe(version)
  expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
})

it.each([
  ['0.0.2', '0.0.1', true],
  ['v0.0.2', '0.0.1', true],
  ['0.1.0', '0.0.9', true],
  ['1.0.0', '0.9.9', true],
  ['0.0.10', '0.0.9', true],
  ['0.0.1', '0.0.1', false],
  ['v0.0.1', '0.0.1', false],
  ['0.0.1', '0.0.2', false],
  ['0.9.9', '1.0.0', false],
  // Not a release of this kind: never taken for a newer one.
  ['', '0.0.1', false],
  ['latest', '0.0.1', false],
  ['0.0.2-beta', '0.0.1', false],
  ['1.2', '0.0.1', false],
  ['0.0.2', 'dev', false],
])('%s after %s: %s', (latest, mine, newer) => {
  expect(isNewer(latest, mine)).toBe(newer)
})
