import { z } from 'zod'

export const settingsSchema = z.object({
  /** Off: the shelf is drawn flat by the interface itself, and no 3D code runs. */
  cases3d: z.boolean().catch(true),
  /** Off: the shelf only shows games, and nothing is sent to the payload loader. */
  launching: z.boolean().catch(true),
  /**
   * Off: the console looks nothing up online. Artwork found before stays. The desktop
   * preview always does, see `src/server/gate.ts`.
   */
  onlineArt: z.boolean().catch(false),
  reducedMotion: z.boolean().catch(false),
  /** Colours the controller's light bar after the game in focus. */
  lightBar: z.boolean().catch(true),
  /** Also shows games from `games.json` that are not installed. */
  showCollection: z.boolean().catch(true),
  showHidden: z.boolean().catch(false),
  /** Also shows what comes with the console: the Store, Settings and so on. */
  showApps: z.boolean().catch(true),
  /** Your own SteamGridDB key, for cover search. Stays on the console. */
  steamGridDbKey: z.string().max(100).catch(''),
  /** Your own names for the tabs, by shelf: `{ ps5: 'Sony' }`. */
  tabNames: z.record(z.string(), z.string().max(18)).catch({}),
  /** Shown instead of the console's own user name. */
  profileName: z.string().max(20).catch(''),
  /** One of the drawn avatars, instead of the console's own picture. */
  avatar: z.string().max(40).catch(''),
  /** Where the shelf was left, so it opens there after a game. */
  place: z.object({ shelf: z.string(), game: z.string() }).optional().catch(undefined),
})

export type Settings = z.infer<typeof settingsSchema>

export const defaultSettings: Settings = settingsSchema.parse({})
