import { parseConfig } from '@prosperokit/cli/config'
import { expect, test } from 'vitest'
import { generateParam } from '../node_modules/@prosperokit/cli/dist/param.js'
import config from '../prosperokit.config'

test('a console that has the app already takes a new version for the same app', () => {
  const param = generateParam(parseConfig(config).app)
  expect(param.titleId).toBe('PPSA91671')
  expect(param.contentId).toBe('UP9000-PPSA91671_00-MYCONSOLEUI00000')
  expect(param.localizedParameters).toMatchObject({ 'en-US': { titleName: 'Kura Launcher' } })
})
