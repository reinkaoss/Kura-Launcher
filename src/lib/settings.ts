import { z } from 'zod'

export const settingsSchema = z.object({
  /** Off: the shelf is drawn flat by the interface itself, and no 3D code runs. */
  cases3d: z.boolean().catch(true),
  /** Off: the shelf only shows games, and nothing is sent to the payload loader. */
  launching: z.boolean().catch(true),
  /** Asks for a game before this app has closed. Off until that was seen to work on a real console. */
  quickStart: z.boolean().catch(false),
  /**
   * Off: neither the console nor the preview looks up artwork. Cached artwork stays.
   */
  onlineArt: z.boolean().catch(false),
  /** Whether to look for artwork has been asked, or settled in Settings. */
  artTold: z.boolean().catch(false),
  reducedMotion: z.boolean().catch(false),
  /** The console's own sounds for moving, selecting and going back. */
  effects: z.boolean().catch(true),
  /** The music of the game in focus. */
  music: z.boolean().catch(true),
  /** Colours the controller's light bar after the game in focus. */
  lightBar: z.boolean().catch(true),
  /** Also shows games from `games.json` that are not installed. */
  showCollection: z.boolean().catch(true),
  showHidden: z.boolean().catch(false),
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
  /**
   * How “Use as home screen” was left. The program for it is gone after a restart of the console,
   * so the app starts it again when this says `stay`. Nothing until it was switched or seen once.
   */
  homeMode: z.enum(['off', 'stay']).optional().catch(undefined),
})

export type Settings = z.infer<typeof settingsSchema>

export const defaultSettings: Settings = settingsSchema.parse({})
