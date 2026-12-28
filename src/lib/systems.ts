/**
 * Every kind of box the shelf can show. Sizes are millimetres, from retail
 * packaging (within a millimetre or two). Labels are plain text on purpose: no
 * console maker's logo is drawn.
 */
export interface CaseShape {
  /** `keep`: hinged plastic case. `carton`: cardboard box. */
  shape: 'keep' | 'carton'
  w: number
  h: number
  d: number
  /** Bare plastic around the printed sheet: opening side, top and bottom. */
  lip?: number
  bevel?: number
  /** Corners on the opening side. */
  radius?: number
  /** Corners on the spine side; small unless set. */
  spineRadius?: number
  plastic: string
  label: string
  /** How wide the loose disc in it is, if there is one. That of a PSP game is in a shell. */
  disc?: number
  /** Branding printed on covers that are not box scans already. */
  band?: {
    at?: 'top' | 'left' | 'corner'
    size: number
    color: string
    end?: string
    rule?: string
    ink: string
    centred?: boolean
  }
}

export interface System {
  name: string
  short: string
  case: CaseShape
  /** Folder of box scans in the libretro thumbnails project. */
  libretro?: string
  /** Whose shop can be asked for a cover without a key. */
  store?: 'playstation' | 'nintendo'
  /** A square tile with an icon on it, not a boxed game. */
  tile?: boolean
}

const bluRay = { shape: 'keep', w: 135, h: 170, d: 14 } as const
const dvd = { shape: 'keep', w: 135, h: 190, d: 14 } as const
const jewel = { shape: 'keep', w: 142, h: 125, d: 10, lip: 1.5, radius: 1 } as const
const switchCase = { shape: 'keep', w: 105, h: 170, d: 10 } as const
const carton = { shape: 'carton', bevel: 0.35, radius: 0.6, plastic: '#3a3a3a' } as const
// Not a box: the thick square tile of something that is not a game.
const tile = {
  shape: 'carton',
  w: 118,
  h: 118,
  d: 7,
  bevel: 0.8,
  radius: 15,
  spineRadius: 15,
  label: '',
} as const

export const SYSTEMS = {
  ps5: {
    name: 'PlayStation 5',
    store: 'playstation',
    short: 'PS5',
    case: {
      ...bluRay,
      plastic: '#2a6fd6',
      label: 'PS5',
      disc: 120,
      band: { size: 18.5, color: '#f4f6f8', rule: '#124290', ink: '#111111' },
    },
  },
  ps4: {
    name: 'PlayStation 4',
    store: 'playstation',
    short: 'PS4',
    libretro: 'Sony - PlayStation 4',
    case: {
      ...bluRay,
      plastic: '#0f57b8',
      label: 'PS4',
      disc: 120,
      band: { size: 18.3, color: '#0055a6', end: '#0190d6', rule: '#e8f0f8', ink: '#ffffff' },
    },
  },
  ps3: {
    name: 'PlayStation 3',
    short: 'PS3',
    libretro: 'Sony - PlayStation 3',
    case: {
      ...bluRay,
      plastic: '#9aa3ad',
      label: 'PS3',
      disc: 120,
      band: { size: 12, color: '#1c1c1e', ink: '#ffffff' },
    },
  },
  ps2: {
    name: 'PlayStation 2',
    short: 'PS2',
    libretro: 'Sony - PlayStation 2',
    case: {
      ...dvd,
      plastic: '#16181d',
      label: 'PlayStation 2',
      disc: 120,
      band: { size: 17, color: '#0a0a0c', rule: '#c8ccd2', ink: '#ffffff' },
    },
  },
  ps1: {
    name: 'PlayStation',
    short: 'PS1',
    libretro: 'Sony - PlayStation',
    case: {
      ...jewel,
      plastic: '#1a1a1c',
      label: 'PlayStation',
      disc: 120,
      band: { at: 'left', size: 14, color: '#101012', ink: '#ffffff' },
    },
  },
  psp: {
    name: 'PlayStation Portable',
    short: 'PSP',
    libretro: 'Sony - PlayStation Portable',
    case: {
      shape: 'keep',
      w: 104,
      h: 177,
      d: 14,
      plastic: '#c9ced4',
      label: 'PSP',
      band: { size: 14, color: '#0c0c0e', ink: '#ffffff' },
    },
  },
  vita: {
    name: 'PlayStation Vita',
    short: 'Vita',
    libretro: 'Sony - PlayStation Vita',
    case: {
      shape: 'keep',
      w: 105,
      h: 135,
      d: 13,
      plastic: '#2477c9',
      label: 'PS Vita',
      band: { size: 14, color: '#0b4fa0', ink: '#ffffff' },
    },
  },
  n64: {
    name: 'Nintendo 64',
    store: 'nintendo',
    short: 'N64',
    libretro: 'Nintendo - Nintendo 64',
    case: { ...carton, w: 179, h: 127, d: 30, label: 'N64' },
  },
  snes: {
    name: 'Super Nintendo',
    store: 'nintendo',
    short: 'SNES',
    libretro: 'Nintendo - Super Nintendo Entertainment System',
    case: { ...carton, w: 179, h: 128, d: 31, label: 'SNES' },
  },
  nes: {
    name: 'Nintendo Entertainment System',
    store: 'nintendo',
    short: 'NES',
    libretro: 'Nintendo - Nintendo Entertainment System',
    case: { ...carton, w: 127, h: 178, d: 22, label: 'NES' },
  },
  gamecube: {
    name: 'GameCube',
    store: 'nintendo',
    short: 'GameCube',
    libretro: 'Nintendo - GameCube',
    case: {
      ...dvd,
      plastic: '#141416',
      label: 'GameCube',
      disc: 80,
      band: { size: 18, color: '#08080a', ink: '#ffffff', centred: true },
    },
  },
  wii: {
    name: 'Wii',
    store: 'nintendo',
    short: 'Wii',
    libretro: 'Nintendo - Wii',
    case: {
      ...dvd,
      plastic: '#e6e8ea',
      label: 'Wii',
      disc: 120,
      band: { size: 14, color: '#f7f8f9', ink: '#8b9096' },
    },
  },
  wiiu: {
    name: 'Wii U',
    store: 'nintendo',
    short: 'Wii U',
    libretro: 'Nintendo - Wii U',
    case: {
      ...dvd,
      plastic: '#1f9ad6',
      label: 'Wii U',
      disc: 120,
      band: { size: 16, color: '#009ac7', ink: '#ffffff' },
    },
  },
  switch: {
    name: 'Nintendo Switch',
    store: 'nintendo',
    short: 'Switch',
    case: {
      ...switchCase,
      plastic: '#c7ccd1',
      label: 'Switch',
      band: { at: 'corner', size: 22, color: '#e70013', ink: '#ffffff' },
    },
  },
  switch2: {
    name: 'Nintendo Switch 2',
    store: 'nintendo',
    short: 'Switch 2',
    case: {
      ...switchCase,
      plastic: '#d7101c',
      label: 'Switch 2',
      band: { size: 20.5, color: '#e70013', ink: '#ffffff', centred: true },
    },
  },
  gb: {
    name: 'Game Boy',
    store: 'nintendo',
    short: 'Game Boy',
    libretro: 'Nintendo - Game Boy',
    case: {
      ...carton,
      w: 125,
      h: 125,
      d: 25,
      label: 'GAME BOY',
      band: { at: 'left', size: 25.6, color: '#b9bec6', ink: '#1f2f7a' },
    },
  },
  gbc: {
    name: 'Game Boy Color',
    store: 'nintendo',
    short: 'GBC',
    libretro: 'Nintendo - Game Boy Color',
    case: {
      ...carton,
      w: 125,
      h: 125,
      d: 25,
      label: 'GAME BOY COLOR',
      band: { at: 'left', size: 25.6, color: '#5b2a8c', ink: '#ffffff' },
    },
  },
  gba: {
    name: 'Game Boy Advance',
    store: 'nintendo',
    short: 'GBA',
    libretro: 'Nintendo - Game Boy Advance',
    case: {
      ...carton,
      w: 125,
      h: 125,
      d: 25,
      label: 'GAME BOY ADVANCE',
      band: { at: 'left', size: 26, color: '#c3c7cf', ink: '#2a2f86' },
    },
  },
  ds: {
    name: 'Nintendo DS',
    store: 'nintendo',
    short: 'DS',
    libretro: 'Nintendo - Nintendo DS',
    case: {
      shape: 'keep',
      w: 137,
      h: 124,
      d: 16,
      plastic: '#1b1c1f',
      label: 'NINTENDO DS',
      band: { at: 'left', size: 14, color: '#101114', ink: '#ffffff' },
    },
  },
  '3ds': {
    name: 'Nintendo 3DS',
    short: '3DS',
    libretro: 'Nintendo - Nintendo 3DS',
    case: {
      shape: 'keep',
      w: 137,
      h: 124,
      d: 13,
      plastic: '#e6e8ea',
      label: 'NINTENDO 3DS',
      band: { at: 'left', size: 14, color: '#c4141e', ink: '#ffffff' },
    },
  },
  megadrive: {
    name: 'Mega Drive',
    short: 'Mega Drive',
    libretro: 'Sega - Mega Drive - Genesis',
    case: { shape: 'keep', w: 133, h: 180, d: 27, plastic: '#121214', label: 'MEGA DRIVE' },
  },
  dreamcast: {
    name: 'Dreamcast',
    short: 'Dreamcast',
    libretro: 'Sega - Dreamcast',
    case: {
      ...jewel,
      plastic: '#dfe3e6',
      label: 'Dreamcast',
      disc: 120,
      // On the side with the hinges: the sheet beside it is square.
      band: { at: 'left', size: 14, color: '#f2f4f5', ink: '#e4631c' },
    },
  },
  xbox: {
    name: 'Xbox',
    short: 'Xbox',
    libretro: 'Microsoft - Xbox',
    case: {
      ...dvd,
      plastic: '#5fae2e',
      label: 'XBOX',
      disc: 120,
      band: { size: 15, color: '#6cbf33', ink: '#0d1a07' },
    },
  },
  xbox360: {
    name: 'Xbox 360',
    short: 'Xbox 360',
    libretro: 'Microsoft - Xbox 360',
    case: {
      ...dvd,
      plastic: '#7cc242',
      label: 'XBOX 360',
      disc: 120,
      band: { size: 15, color: '#e9ecee', rule: '#7cc242', ink: '#4d5359' },
    },
  },
  pc: {
    name: 'PC',
    short: 'PC',
    case: {
      ...dvd,
      plastic: '#17181b',
      label: 'PC',
      disc: 120,
      band: { size: 12, color: '#1d1f24', ink: '#ffffff' },
    },
  },
  // Where the console keeps what is not a game: media apps and homebrew.
  media: {
    name: 'Media',
    short: 'Media',
    tile: true,
    case: { ...tile, plastic: '#2a2233' },
  },
  // What comes with the console: the Store, Settings and so on.
  app: {
    name: 'App',
    short: 'Apps',
    tile: true,
    case: { ...tile, plastic: '#1b2230' },
  },
  other: {
    name: 'Other',
    short: 'Other',
    // No console is known, so none is printed on it.
    case: { ...bluRay, plastic: '#24272e', label: '' },
  },
} as const satisfies Record<string, System>

export type SystemId = keyof typeof SYSTEMS

export const SYSTEM_IDS = Object.keys(SYSTEMS) as [SystemId, ...SystemId[]]

export function system(id: SystemId): System {
  return SYSTEMS[id]
}

/** Shown as a tile with its icon: no box, no cover search, no wide picture. */
export function isTile(id: SystemId): boolean {
  return system(id).tile === true
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Finds a system by id, short or full name (`"Switch 2"`, `"Nintendo 64"`). */
export function findSystem(label: string): SystemId | undefined {
  const want = squash(label)
  return SYSTEM_IDS.find((id) =>
    [id, SYSTEMS[id].short, SYSTEMS[id].name].map(squash).includes(want),
  )
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const curved = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
/** The colour that a cover without a picture is printed on, as light as a white title allows. */
const INK_ROOM = 0.16
/** No darker than this, or it cannot be told from black. */
const LEAST = 0.06

/**
 * The strip of a cover without a picture, which always names the system: the one of its
 * boxes, or a plain one when they have none, or only a corner that the title would touch.
 * As `with_strip` in `native/shelf/render/src/print.rs`.
 */
export function standInBand(id: SystemId): CaseShape['band'] {
  const { band, label } = system(id).case
  if (isTile(id) || !label) return undefined
  if (!band) return { size: 18, color: '#f0f2f7', ink: '#16181d' }
  return band.at === 'corner' ? { ...band, at: 'top', size: 18 } : band
}

/**
 * What stands for a cover that nobody has a picture of: the more colourful of the strip
 * and the plastic, light at the top and dark at the bottom. As `house_colour` and `plain`
 * in `native/shelf/render/src/print.rs`, so that a game looks the same everywhere.
 */
export function printColours(id: SystemId): { top: string; bottom: string; rule: string } {
  const { band, plastic } = system(id).case
  const [a, b] = [band?.color ?? plastic, plastic].map((hex) =>
    [1, 3, 5].map((i) => linear(Number.parseInt(hex.slice(i, i + 2), 16) / 255)),
  ) as [number[], number[]]
  const chroma = (c: number[]) => Math.max(...c) - Math.min(...c)
  const base = chroma(a) >= chroma(b) ? a : b
  const light = (c: number[]) => 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0)
  const own = Math.max(0.001, light(base))
  const accent = base.map((v) => (v * Math.min(INK_ROOM, Math.max(LEAST, own))) / own)
  const hex = (scale: number, white = 0) =>
    `#${accent
      .map((v) => Math.round(255 * curved(Math.min(1, v * scale + white))))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')}`
  return { top: hex(0.9, 0.012), bottom: hex(0.1), rule: hex(3, 0.2) }
}
