import type { SystemId } from './systems'

/**
 * Where Wikimedia Commons keeps each console's logo. The app has none of them in it: a
 * console that may go online saves those it needs, once, see `src/server/logos.ts`.
 */
export interface SystemLogo {
  /** The path of the drawing on Commons. */
  from: string
  /** Width over height. */
  ratio: number
  /**
   * `shape`: only an outline, drawn in the colour of the lettering on the system's boxes.
   * `field`: on a field of its own, so it needs nothing around it.
   * `colours`: in colours of its own, for a white background.
   */
  kind: 'shape' | 'field' | 'colours'
  /** How much of it from the top is shown where it is small: not the fine print below. */
  part?: number
  /** The colour of its field, for one too long to fill a badge by itself. */
  ground?: string
}

const shape = (from: string, ratio: number, part?: number): SystemLogo => ({
  from,
  ratio,
  kind: 'shape',
  part,
})
const field = (from: string, ratio: number, ground?: string): SystemLogo => ({
  from,
  ratio,
  kind: 'field',
  ground,
})
const colours = (from: string, ratio: number): SystemLogo => ({ from, ratio, kind: 'colours' })

export const SYSTEM_LOGOS: Partial<Record<SystemId, SystemLogo>> = {
  ps5: shape('c/cb/PlayStation_5_logo_and_wordmark.svg', 4.59),
  ps4: shape('8/87/PlayStation_4_logo_and_wordmark.svg', 4.76),
  ps3: shape('0/05/PlayStation_3_logo_(2009).svg', 2.38, 0.64),
  ps2: shape('8/8a/PlayStation_2_wordmark.svg', 5.15),
  ps1: shape('9/94/PlayStation_Wordmark.svg', 5.05),
  psp: shape('0/0e/PSP_Logo.svg', 3.25, 0.64),
  vita: shape('3/3d/PlayStation_Vita_logo.svg', 3.47, 0.64),
  n64: colours('5/5f/Nintendo_64_wordmark.svg', 6.85),
  snes: shape('2/2c/SNES_logo.svg', 4, 0.74),
  nes: colours('0/0d/NES_logo.svg', 2.7),
  gamecube: shape('2/29/Nintendo_GameCube_Official_Logo.svg', 4.42),
  wii: shape('b/bc/Wii.svg', 2.29),
  wiiu: shape('7/7e/WiiU.svg', 3.52),
  switch: field('f/f0/Nintendo_Switch_logo.svg', 1),
  switch2: field('c/c9/Nintendo_Switch_2_logo.svg', 1),
  gb: shape('f/f2/Nintendo_Game_Boy_Logo.svg', 5.68),
  gbc: shape('c/c5/Game_Boy_Color_logo.svg', 2.44),
  gba: field('5/50/Game_Boy_Advance_logo.svg', 8.58, '#1f00cc'),
  ds: shape('a/af/Nintendo_DS_Logo.svg', 6.41),
  '3ds': shape('8/89/Nintendo_3DS_logo.svg', 8.33),
  megadrive: field('6/63/MegaDriveJPLogo.svg', 1.47),
  dreamcast: shape('b/b9/Dreamcast_logo_PAL.svg', 1.32),
  xbox: shape('1/18/Xbox_Logo_2001.svg', 2.92),
  xbox360: colours('8/85/X_Box_360_logo.svg', 4.63),
}

/** The saved logos by system; `null` when there is none. Not asked for yet when left out. */
export type Logos = Partial<Record<SystemId, string | null>>
