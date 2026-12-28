import { z } from 'zod'
import { describeGame } from './descriptions'
import { FACT_RULES, type Facts } from './facts'
import type { Heroes } from './heroes'
import { isTile, SYSTEM_IDS, type SystemId, system } from './systems'
import { artName, compareTitles, displayTitle, titleKey, withoutEdition } from './titles'

/** A title installed on the console. */
export const installedSchema = z.object({
  titleId: z.string(),
  name: z.string(),
  system: z.enum(SYSTEM_IDS),
  path: z.string().optional().catch(undefined),
  icon: z.string().optional(),
  /** What the console's own home screen has behind it. */
  scene: z.string().optional(),
})
export type Installed = z.infer<typeof installedSchema>

/** How games sold for the two consoles are numbered; anything else is an app or homebrew. */
const RETAIL = /^(PPSA|ECAS|ELAS|ELJS|ELJM|CUSA|PLAS|PLJS|PLJM|PCAS|PCJS|PCKS)\d{5}$/

/** Where a title installed on the console goes until the player says otherwise. */
export function systemOf(titleId: string, platform: string): SystemId {
  if (!RETAIL.test(titleId)) return 'media'
  if (platform === 'ps5' || platform === 'ps4') return platform
  return /^(PPSA|E)/.test(titleId) ? 'ps5' : 'ps4'
}

/** What the player changed about one game. Anything left out stays as detected. */
export const editSchema = z.object({
  system: z.enum(SYSTEM_IDS).optional(),
  title: z.string().min(1).max(120).optional(),
  /** An image, or `plain` for a printed title. */
  cover: z.string().optional(),
  hidden: z.boolean().optional(),
})
export type Edit = z.infer<typeof editSchema>

export const editsSchema = z.record(z.string(), editSchema)
export type Edits = z.infer<typeof editsSchema>

/**
 * The same as it is read back: what this version does not know, such as a system
 * added in a later one, is left out without taking the other changes with it.
 */
export const savedEditsSchema: z.ZodType<Edits> = z.record(
  z.string(),
  z
    .object({
      system: editSchema.shape.system.catch(undefined),
      title: editSchema.shape.title.catch(undefined),
      cover: editSchema.shape.cover.catch(undefined),
      hidden: editSchema.shape.hidden.catch(undefined),
    })
    .catch({}),
)

/** A game listed in `games.json`: part of the collection, installed or not. */
export interface Listed {
  name: string
  about?: string
  system: SystemId
}

export interface Game {
  /** Title ID when installed, otherwise `system:title`. */
  id: string
  title: string
  /** One line about it, empty when there is none. */
  about: string
  /** Two or three sentences about it; the line above when there is no more to say. */
  story: string
  system: SystemId
  cover?: string
  /** The wide picture behind the cases while this game is in focus. */
  hero?: string
  /** Whether that picture has the game's name in it, as Nintendo's have. */
  titled?: boolean
  /** The game's name as its own artwork, shown in place of the plain title. */
  logo?: string
  path?: string
  icon?: string
  /** What the console's own home screen has behind it. */
  scene?: string
  /** What this game's artwork is called. */
  art: string
  /** Set when a cover from the internet would improve this case. */
  scan: boolean
  /** Set while something about it may still be found out online. */
  ask?: { name: string; system: SystemId; title: string }
  /** Can be started on this console. */
  installed: boolean
  edited: boolean
  /** The cover someone picked for it: the title alone, or a picture. */
  chosen?: 'plain' | 'own'
  hidden: boolean
  detected: { title: string; system: SystemId }
}

/** What the console lists its packages as. */
const isBoxed = (id: SystemId) => id === 'ps5' || id === 'ps4' || id === 'media'

/** Finds bundled artwork, for example `n64-super-mario-64-cover`. */
export type FindArt = (name: string) => string | undefined

interface Sources {
  installed: Installed[]
  listed: Listed[]
  edits: Edits
  art: FindArt
  /** Covers looked for online, by artwork name; `null` when there is none. */
  found?: Record<string, string | null>
  heroes?: Heroes
  facts?: Facts
}

const nintendo = (id: SystemId) => system(id).store === 'nintendo'
/** Every line ends like a sentence, whoever wrote it. */
const ended = (line: string) => (!line || /[.!?…]$/.test(line) ? line : `${line}.`)

/** Everything that belongs on the shelf, hidden games included, in shelf order. */
export function buildGames({
  installed,
  listed,
  edits,
  art,
  found = {},
  heroes = {},
  facts = {},
}: Sources): Game[] {
  const key = (system: SystemId, title: string) => `${system}:${titleKey(title)}`
  const list = new Map(listed.map((g) => [key(g.system, g.name), g]))
  const onConsole = new Set<string>()

  const make = (id: string, name: string, detected: SystemId, have?: Partial<Installed>): Game => {
    const icon = have?.icon
    const edit = edits[id] ?? {}
    const title = edit.title ?? displayTitle(name)
    // The console calls every package its own, whatever game is in it.
    const packed = have !== undefined && isBoxed(detected)
    const auto = (packed ? facts[artName(detected, title)]?.system : undefined) ?? detected
    const listedAs = edit.system ?? detected
    const fact = facts[artName(listedAs, title)]
    const system = edit.system ?? auto
    const file = artName(system, title)
    const cover = edit.cover === 'plain' ? undefined : edit.cover
    const bundled = art(`${file}-cover`)
    // An app is known by its icon; a game by its box.
    const tile = isTile(system)
    const picture = edit.cover
      ? undefined
      : tile
        ? (icon ?? bundled)
        : (bundled ?? found[file] ?? icon)
    // Also under its own name: a game that was renamed keeps its text.
    const own = (
      list.get(key(system, title)) ??
      list.get(key(detected, name)) ??
      list.get(`${system}:${withoutEdition(titleKey(title))}`)
    )?.about
    const known = tile ? undefined : (describeGame(title) ?? describeGame(name))
    const about = own ?? known?.about ?? fact?.about ?? ''
    const wanted = (packed && !edit.system) || (!tile && !own && !known)
    // A game that is moved to another console keeps its pictures until there are others.
    const here = heroes[file]
    const before = heroes[artName(detected, title)]
    const wide = art(`${file}-hero`)
    const from = here?.file ? here : before
    // Made for this screen, and there without the internet. In a package with another console's
    // game it is whatever somebody put there.
    const scene = have?.scene
    const best = wide ?? (system === detected ? scene : undefined)
    return {
      id,
      title,
      about: ended(about),
      story: own ?? known?.story ?? fact?.story ?? ended(about),
      ask:
        fact?.rules === FACT_RULES || !wanted
          ? undefined
          : { name: artName(listedAs, title), system: listedAs, title },
      system,
      cover: cover ?? picture,
      hero: best ?? from?.file ?? scene,
      // Not known of one that was saved long ago: then by whose shop was asked first.
      titled:
        !best &&
        Boolean(from?.file) &&
        (from?.titled ?? nintendo(from === here ? system : detected)),
      logo: here?.logo ?? before?.logo ?? undefined,
      path: have?.path,
      icon,
      scene,
      art: file,
      scan: !tile && !edit.cover && !bundled,
      installed: have !== undefined,
      edited: Boolean(edit.system || edit.title || edit.cover),
      chosen: edit.cover ? (edit.cover === 'plain' ? 'plain' : 'own') : undefined,
      hidden: edit.hidden ?? false,
      detected: { title: displayTitle(name), system: auto },
    }
  }

  const games = installed.map((g) => {
    const game = make(g.titleId, g.name, g.system, g)
    for (const [system, title] of [
      [game.system, game.title],
      [g.system, g.name],
    ] as const) {
      onConsole.add(key(system, title)).add(`${system}:${withoutEdition(titleKey(title))}`)
    }
    return game
  })
  for (const [k, g] of list) {
    // An installed copy replaces the listed one.
    if (!onConsole.has(k)) games.push(make(k, g.name, g.system))
  }
  // Games by title, those that can be started first; then media, then the apps.
  const rank = (g: Game) =>
    g.system === 'app' ? 3 : g.system === 'media' ? 2 : g.installed ? 0 : 1
  return games.sort(
    (a, b) => rank(a) - rank(b) || compareTitles(a.title, b.title) || (a.id < b.id ? -1 : 1),
  )
}

export type ShelfId = SystemId | 'all'

/** The tabs: `all`, every system that has something on it, and always Media. */
export function shelvesOf(games: Game[]): ShelfId[] {
  const used = new Set<SystemId>(games.map((g) => g.system)).add('media')
  return ['all', ...SYSTEM_IDS.filter((id) => used.has(id))]
}

/** Applies a change to one game's edit and drops what matches the detected value. */
export function mergeEdit(edits: Edits, game: Game, change: Edit): Edits {
  const next: Edit = { ...edits[game.id], ...change }
  if (next.system === game.detected.system) next.system = undefined
  if (!next.title?.trim() || next.title === game.detected.title) next.title = undefined
  if (!next.hidden) next.hidden = undefined
  const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as Edit
  const { [game.id]: _, ...rest } = edits
  return Object.keys(kept).length ? { ...rest, [game.id]: kept } : rest
}

export const isTitled = (game: Game) => game.titled === true
