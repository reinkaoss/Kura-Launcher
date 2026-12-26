import { prosperokit } from '@prosperokit/vite'
import { defineConfig, type Plugin } from 'vite'

/** In `fonts/`: the open typeface closest to the console's own, which may not be shipped. */
const TYPEFACE = 'Noto Sans'

/**
 * Sets the typeface of every text, the ones in ProsperoKit's own parts included.
 * The engine has no setting for it and hands nothing down from parent to child,
 * so the one component all text goes through is given a default.
 */
function typeface(): Plugin {
  const plain = "createElement('Text', { ...props, ref }"
  return {
    name: 'typeface',
    transform(code, id) {
      if (!/@prosperokit\/react\/dist\/components\/Text\.js/.test(id)) return
      if (!code.includes(plain)) throw new Error('typeface: ProsperoKit has changed its Text')
      const style = `[{ fontFamily: ${JSON.stringify(TYPEFACE)} }, props.style]`
      return {
        code: code.replace(plain, `createElement('Text', { ...props, style: ${style}, ref }`),
        map: null,
      }
    },
  }
}

export default defineConfig({
  plugins: [typeface(), prosperokit()],
})
