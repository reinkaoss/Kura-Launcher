import { createServerFn } from '@tanstack/react-start'
import type { Facts } from '../lib/facts'
import type { Edits, Installed } from '../lib/games'
import type { Heroes } from '../lib/heroes'
import type { Settings } from '../lib/settings'
import type { Logos } from '../lib/system-logos'
import { type AppIcons, savedIcons } from './apps'
import { savedInstalled } from './console'
import { savedCovers, savedHeroes, savedOutdated } from './covers'
import { savedFacts } from './facts'
import { savedLogos } from './logos'
import { savedEdits, savedSettings } from './settings'

/** All that the shelf is made of. */
export interface Shelf {
  settings: Settings
  edits: Edits
  installed: Installed[]
  /** Covers looked for online, by artwork name; `null` when there is none. */
  found: Record<string, string | null>
  /** Covers in `found` that a scan of the printed box can replace, by artwork name. */
  outdated: string[]
  heroes: Heroes
  facts: Facts
  icons: AppIcons
  /** The consoles' own logos. */
  logos: Logos
}

/**
 * Everything the shelf needs to open, in one call and from the app's own files
 * only. The console answers one call at a time, so nothing here may wait for
 * another program or for the network.
 */
export const readShelf = createServerFn({ method: 'GET' }).handler(async (): Promise<Shelf> => {
  const [settings, edits, installed, found, outdated, heroes, facts, icons, logos] =
    await Promise.all([
      savedSettings(),
      savedEdits(),
      savedInstalled(),
      savedCovers(),
      savedOutdated(),
      savedHeroes(),
      savedFacts(),
      savedIcons(),
      savedLogos(),
    ])
  return { settings, edits, installed, found, outdated, heroes, facts, icons, logos }
})
