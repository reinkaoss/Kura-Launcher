import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { Busy } from '../lib/busy'
import { describeGame } from '../lib/descriptions'
import { FACT_RULES, type Fact, type Facts, factsSchema, shorten } from '../lib/facts'
import { isTile, type SystemId, system } from '../lib/systems'
import { artName, gameKey } from '../lib/titles'
import {
  answer,
  ask,
  hasBoxScan,
  isAnyResting,
  isGamePage,
  type Look,
  mustBeOnline,
  nintendoGames,
  query,
  startLookUp,
  steamApp,
} from './covers'
import { inTurn, readCache, writeJson } from './files'

const FACTS = 'data://facts.json'

/** Room for the two lines on the home screen, and for the text on the page of the game. */
const LINE = 96
const STORY = 260

/** What Nintendo's site calls its consoles, oldest first. */
const NINTENDO: [string, SystemId][] = [
  ['Nintendo Entertainment System', 'nes'],
  ['Game Boy', 'gb'],
  ['Super Nintendo Entertainment System', 'snes'],
  ['Nintendo 64', 'n64'],
  ['Game Boy Color', 'gbc'],
  ['Game Boy Advance', 'gba'],
  ['Nintendo GameCube', 'gamecube'],
  ['Nintendo DS', 'ds'],
  ['Wii', 'wii'],
  ['Nintendo 3DS', '3ds'],
  ['Wii U', 'wiiu'],
  ['Nintendo Switch', 'switch'],
  ['Nintendo Switch 2', 'switch2'],
]
const age = (id: SystemId) => NINTENDO.findIndex(([, system]) => system === id)

/**
 * Whether a game that the console lists as its own is one of Nintendo's, put in a package:
 * Nintendo sells it under this very name, and it is on neither PlayStation nor Steam.
 * `null` when it is not; `undefined` when that could not be found out.
 */
async function nintendoSystem(title: string): Promise<SystemId | null | undefined> {
  if (hasBoxScan('ps5', title) || hasBoxScan('ps4', title)) return null
  const games = await ask(['nintendo', () => nintendoGames('switch2', title)])
  if (!games) return games
  const systems = games
    .filter((g) => g.publisher === 'Nintendo' && gameKey(g.title) === gameKey(title))
    .flatMap((g) => {
      // One entry names the console a game was made for, and those it was sold on again.
      const on = NINTENDO.find(([name]) => g.system_names_txt?.includes(name))
      return on ? [on[1]] : []
    })
    .sort((a, b) => age(a) - age(b))
  const [oldest] = systems
  if (!oldest) return null
  const app = await ask(['steam', () => steamApp(title)])
  if (app !== null) return app === undefined ? undefined : null
  // A remake for the Switch is what is played today; otherwise it is the original.
  const newest = systems.at(-1) ?? oldest
  return age(newest) >= age('switch') ? newest : oldest
}

type Text = Pick<Fact, 'about' | 'story'>

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>' }

/** One paragraph of plain text. */
function plain(text: string): string {
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|quot|#39|lt|gt);/g, (_, name) => ENTITIES[name] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+(?=\S)/)

/** And not about who made it, when it came out or what it follows. */
const isAboutPlaying = (sentence: string) =>
  /\b(players?|story|plot|follows|set in|takes place|controls?)\b/i.test(sentence) &&
  !/\b(released?|published|develop\w*|instal?lments?|sequel|critics?|reviews?|remaster\w*)\b/i.test(
    sentence,
  )

function textOf(raw: string | null | undefined): Text | null {
  // Some of Nintendo's texts are only about the page they stand on.
  const text = sentencesOf(plain(raw ?? ''))
    .filter((s) => !/\bofficial (web)?site\b/i.test(s))
    .join(' ')
  return text ? { about: shorten(text, LINE), story: shorten(text, STORY) } : null
}

const steamDetails = z.record(
  z.string(),
  z.object({ data: z.object({ short_description: z.string() }).optional() }),
)

async function steamText(title: string): Promise<Text | null> {
  const app = await steamApp(title)
  if (app === null) return null
  const found = await answer(
    `https://store.steampowered.com/api/appdetails?appids=${app}&filters=basic&l=english`,
  )
  const text = found ? steamDetails.parse(found)[app]?.data?.short_description : null
  // It is told here of a game for a console.
  const sentences = sentencesOf(plain(text ?? ''))
  return textOf(sentences.filter((s) => !/\b(PC|Steam)\b/.test(s)).join(' '))
}

const wikipedia = z.object({
  query: z
    .object({
      pages: z.record(
        z.string(),
        z.object({
          title: z.string(),
          extract: z.string().optional(),
          pageprops: z.object({ 'wikibase-shortdesc': z.string().optional() }).optional(),
        }),
      ),
    })
    .optional(),
})

/** Its text may be used by anyone who says where it is from. */
async function wikipediaText(title: string): Promise<Text | null> {
  const found = await answer(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(`${title} video game`)}&prop=extracts%7Cpageprops&ppprop=wikibase-shortdesc&exintro=1&explaintext=1&exsentences=6&exlimit=5`,
  )
  const pages = Object.values((found ? wikipedia.parse(found).query?.pages : null) ?? {})
  const page = pages.find((p) => isGamePage(p.title, p.pageprops?.['wikibase-shortdesc'], title))
  // Other spellings and names in brackets take more room than the game itself.
  const text = plain(page?.extract ?? '').replace(/ \([^()]*\)/g, '')
  if (!text) return null
  const [first = text] = text.split(/,? (?:developed|published|created|produced) (?:and|by) /)
  const source = ' (Wikipedia)'
  // Its title stands right above it.
  const about = first.replace(/^.{1,80}? (?:is|was) a(n?) (?=[\w-])/, 'A$1 ')
  // "A 1998 platform game" says little: what one does in it is better.
  const isPlain = /^An? (\d{4} )?([\w-]+ ){0,4}(video )?game\.?$/.test(about)
  const played = isPlain ? sentencesOf(text).slice(1).find(isAboutPlaying) : undefined
  return {
    about: played
      ? shorten(
          played.replace(/^In [^,]{1,60}, (\w)/, (_, c: string) => c.toUpperCase()),
          LINE,
        )
      : shorten(about.replace(/(?<![.!?])$/, '.'), LINE),
    story: shorten(text, STORY - source.length) + source,
  }
}

function textLooks(id: SystemId, title: string): Look<Text>[] {
  const { store, libretro } = system(id)
  const looks: Look<Text>[] = []
  if (store === 'nintendo') {
    looks.push([
      'nintendo',
      async () => textOf((await nintendoGames(id, title)).map((g) => g.excerpt).find(Boolean)),
    ])
  }
  // What it sells under the name of an older game is often a remake.
  if (!libretro || store === 'playstation') looks.push(['steam', () => steamText(title)])
  looks.push(['wikipedia', () => wikipediaText(title)])
  return looks
}

/**
 * Finds out about one game, once: whether it is really from another system, and a text
 * about it when the app has none of its own. Rejects when nobody can be asked.
 */
export const fetchFacts = createServerFn({ method: 'POST' })
  .validator(query)
  .handler(async ({ data }): Promise<Fact> => {
    startLookUp()
    const name = artName(data.system, data.title)
    const known = (await savedFacts())[name]
    if (known?.rules === FACT_RULES) return known
    await mustBeOnline()

    const listed = data.system
    const boxed = listed === 'ps5' || listed === 'ps4' || listed === 'media'
    const other = boxed ? await nintendoSystem(data.title) : null
    let sure = other !== undefined
    const id = other ?? listed
    let text: Text = { about: null, story: null }
    if (!isTile(id) && !describeGame(data.title)) {
      for (const look of textLooks(id, data.title)) {
        const found = await ask(look)
        if (found) {
          text = found
          break
        }
        if (found === undefined) sure = false
      }
    }
    const fact: Fact = { system: other ?? known?.system ?? null, ...text, rules: FACT_RULES }
    if (!sure && !fact.system && !fact.about) {
      throw isAnyResting() ? new Busy(data.title) : new Error('Nobody could be asked about it.')
    }
    if (sure) await inTurn(async () => writeJson(FACTS, { ...(await savedFacts()), [name]: fact }))
    return fact
  })

/** Everything found out so far. Asks no network. */
export function savedFacts(): Promise<Facts> {
  return readCache(FACTS, factsSchema, {})
}
