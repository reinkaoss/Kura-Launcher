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

/** The desktop host can exercise both Switch generations without changing console libraries. */
function previewGames(): Plugin {
  return {
    name: 'preview-games',
    enforce: 'pre',
    transform(code, id) {
      if (!process.env.PK_HOST_BIN || id !== `${process.cwd()}/games.json`) return
      const games = JSON.parse(code) as Record<string, { name: string; about?: string }[]>
      games.Switch ??= []
      const titles = games.Switch
      for (const game of [
        { name: 'Super Mario Odyssey', about: 'Travel from kingdom to kingdom with Cappy.' },
        { name: 'Mario Kart 8 Deluxe', about: 'Race friends on the same screen.' },
        { name: 'Metroid Dread', about: 'Explore the depths of planet ZDR.' },
        { name: 'Animal Crossing: New Horizons', about: 'Make a deserted island your home.' },
      ]) {
        if (!titles.some((entry) => entry.name === game.name)) titles.push(game)
      }
      return { code: JSON.stringify(games), map: null }
    },
  }
}

export default defineConfig({
  plugins: [previewGames(), typeface(), prosperokit()],
})
