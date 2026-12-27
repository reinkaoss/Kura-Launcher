import { z } from 'zod'
import type { Game } from '@/lib/games'

// First release of the game, independent of later ports and remasters.
const originals: Record<string, [string, number]> = {
  'ps5-balatro': ['Deckbuilding roguelike', 2024],
  'ps4-bayonetta': ['Action', 2009],
  'ps5-black-myth-wukong': ['Action RPG', 2024],
  'ps4-horizon-zero-dawn-complete-edition': ['Action RPG', 2017],
  'switch2-legend-of-zelda-ocarina-of-time': ['Action adventure', 1998],
  'n64-legend-of-zelda-ocarina-of-time': ['Action adventure', 1998],
  'gamecube-luigis-mansion': ['Action adventure', 2001],
  'n64-mario-kart-64': ['Kart racing', 1996],
  'switch2-mario-kart-world': ['Kart racing', 2025],
  'gba-metroid-fusion': ['Action platformer', 2002],
  'ps5-octopath-traveler': ['Role-playing', 2018],
  'ps5-pacific-drive': ['Survival', 2024],
  'psp-patapon': ['Rhythm strategy', 2007],
  'ps4-persona-5-royal': ['Role-playing', 2019],
  'ps5-returnal': ['Roguelike shooter', 2021],
  'ps2-shadow-of-colossus': ['Action adventure', 2005],
  'dreamcast-sonic-adventure': ['3D platformer', 1998],
  'switch-super-mario-odyssey': ['3D platformer', 2017],
  'snes-super-mario-world': ['Platformer', 1990],
}

// data://game-details.json, keyed by title ID or the name used in covers.json.
// Screenshots are filenames relative to data://screenshots/ and never URLs.
const extra = z.object({
  genre: z.string().trim().min(1).max(32).optional().catch(undefined),
  release: z
    .union([z.iso.date(), z.string().regex(/^\d{4}$/)])
    .optional()
    .catch(undefined),
  screenshots: z
    .array(
      z
        .string()
        .regex(/^[a-z0-9_-][a-z0-9_ .-]{0,95}\.(png|jpe?g)$/i)
        .catch(''),
    )
    .catch([])
    .transform((names) => [...new Set(names.filter(Boolean))].slice(0, 3)),
})
export const extras = z.record(z.string(), extra.catch({ screenshots: [] }))
export function gameExtras(game: Pick<Game, 'art' | 'id'>, data: z.infer<typeof extras> = {}) {
  const local = data[game.id] ?? data[game.art]
  const [genre, year] = originals[game.art] ?? []
  return {
    genre: local?.genre ?? genre,
    release: local?.release ?? year,
    screenshots: (local?.screenshots ?? []).map((name) => `data://screenshots/${name}`),
  }
}
