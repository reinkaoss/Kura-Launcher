import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ART_SOURCES } from '../lib/heroes'

const files = new Map<string, string | Uint8Array>()
const web = new Map<string, Uint8Array | string>()
const asked: string[] = []
let online = true
let platform = 'host'
/** Hosts that do not answer, as on a console that blocks them. */
const blocked: string[] = []
/** These say that they were asked too often. */
const busy: string[] = []
/** Hosts that never answer: each question takes as long as it is given. */
const silent: string[] = []
const waits: number[] = []
let now = 0

vi.mock('@prosperokit/native/server', () => ({
  system: { info: async () => ({ platform }) },
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) =>
      path === 'data://settings.json' && platform === 'host'
        ? '{"onlineArt":true}'
        : files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      files.set(path, data)
    },
    remove: async ({ path }: { path: string }) => {
      files.delete(path)
    },
    mkdir: async () => {},
  },
  http: {
    request: async ({ url, timeoutMs = 0 }: { url: string; timeoutMs?: number }) => {
      asked.push(url)
      waits.push(timeoutMs)
      if (silent.some((host) => url.includes(host))) {
        now += timeoutMs
        throw new Error('timed out')
      }
      if (!online || blocked.some((host) => url.includes(host))) throw new Error('offline')
      if (busy.some((host) => url.includes(host))) return { status: 429, body: new Uint8Array() }
      if (url.includes('%25')) return { status: 400, body: new Uint8Array() }
      const hit = [...web].find(([part]) => decodeURIComponent(url).includes(part))?.[1]
      const body = typeof hit === 'string' ? new TextEncoder().encode(hit) : hit
      return { status: body ? 200 : 404, body: body ?? new Uint8Array() }
    },
  },
}))
// The server functions run in this process on the console too.
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = {
      validator: () => fn,
      handler: (run: unknown) => run,
    }
    return fn
  },
}))

const {
  fetchHero,
  fetchScan,
  isBlack,
  isLogoOf,
  isNamedLogoOf,
  resetSources,
  savedCovers,
  savedHeroes,
  savedOutdated,
  saveCover,
  searchCovers,
} = await import('./covers')
const { imageType, isClear } = await import('./pictures')
// 256 by 256, as much of a picture as is looked at.
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3])
const png = new Uint8Array(24)
png.set([0x89, 0x50, 0x4e, 0x47])
png.set([0, 0, 1, 0, 0, 0, 1, 0], 16)
/** Only as much of a PNG as says how large it is and how its colours are stored. */
const pngOf = (colours: number, ...rest: number[]) => {
  const start = new Uint8Array(40)
  start.set(png)
  start.set([0, 0, 1, 0, 0, 0, 1, 0, 8, colours], 16)
  start.set(rest, 30)
  return start
}

beforeEach(() => {
  files.clear()
  web.clear()
  asked.length = 0
  online = true
  platform = 'host'
  blocked.length = 0
  busy.length = 0
  silent.length = 0
  waits.length = 0
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  resetSources()
})
afterEach(() => {
  vi.restoreAllMocks()
})

const INDEX = 'data://covers.json'
const saved = (path: string) => JSON.parse(String(files.get(path)))
const askedOf = (part: string) => asked.filter((url) => decodeURIComponent(url).includes(part))

const SONY = 'https://vulcan.dl.playstation.net/ap/rnd'
const SMALLER = 'https://image.api.playstation.com/vulcan/ap/rnd'
const product = (name: string, console: string, art: string, kinds = [10, 12, 13]) => ({
  name,
  playable_platform: [console],
  images: kinds.map((type) => ({ type, url: `${SONY}/${art}-${type}.png` })),
})
/** The page of a product, with the pictures it names among everything else. */
const productPage = (id: string, pictures: Record<string, string>) => {
  const media = Object.entries(pictures).map(([role, url]) => ({ role, type: 'IMAGE', url }))
  web.set(`en-gb/product/${id}`, `<html><script>${JSON.stringify({ media })}</script></html>`)
}
const playStation = (title: string, ...links: unknown[]) =>
  web.set(`tumbler/GB/en/999/${title}?`, JSON.stringify({ links }))

describe('covers', () => {
  it('knows the two formats the console can draw', () => {
    expect([jpg, png, new Uint8Array([1, 2, 3, 4])].map(imageType)).toEqual(['jpg', 'png', null])
  })

  it('looks for a box scan once, and remembers when there is none', async () => {
    web.set('Super Mario 64 (USA).png', png)
    const mario = { data: { system: 'n64', title: 'Super Mario 64' } } as const
    expect(await fetchScan(mario)).toBe('data://covers/n64-super-mario-64.png')
    const none = { data: { system: 'n64', title: 'No Such Game' } } as const
    expect(await fetchScan(none)).toBeNull()
    const before = asked.length
    await fetchScan(mario)
    await fetchScan(none)
    expect(asked).toHaveLength(before)
  })

  it('remembers nothing while offline', async () => {
    online = false
    const game = { data: { system: 'ps5', title: 'Offline Game', key: '' } } as const
    await expect(fetchScan(game)).rejects.toThrow('offline')
    await expect(fetchHero(game)).rejects.toThrow('offline')
    expect(files.size).toBe(0)
  })

  it("takes Steam's pictures only for the same game", async () => {
    web.set(
      'term=Elden Ring',
      '{"items":[{"id":2,"name":"ELDEN RING NIGHTREIGN"},{"id":1,"name":"ELDEN RING"}]}',
    )
    web.set('apps/1/library_hero', jpg)
    web.set('apps/1/library_600x900', jpg)
    const game = { system: 'ps5', title: 'Elden Ring', key: '' } as const
    expect(await fetchHero({ data: game })).toEqual({
      file: 'data://covers/ps5-elden-ring-hero.jpg',
      titled: false,
      logo: null,
      keyed: false,
      sources: ART_SOURCES,
    })
    expect(await searchCovers({ data: game })).toMatchObject([
      { source: 'Box scan' },
      { source: 'Steam' },
    ])
  })

  it('falls back when SteamGridDB refuses the key', async () => {
    const data = { system: 'ps5', title: 'Refused', key: 'bad' } as const
    expect(await fetchHero({ data })).toEqual({
      file: null,
      logo: null,
      keyed: true,
      sources: ART_SOURCES,
    })
    // Not asked again now, but once more after the key was put right.
    expect(saved('data://heroes.json')).toHaveProperty('ps5-refused.keyed', false)
  })

  it("saves Steam's logo of the game next to its wide picture", async () => {
    web.set('term=Elden Ring', '{"items":[{"id":1,"name":"ELDEN RING"}]}')
    web.set('apps/1/library_hero', jpg)
    web.set('apps/1/logo.png', png)
    const data = { system: 'pc', title: 'Elden Ring', key: '' } as const
    const hero = {
      file: 'data://covers/pc-elden-ring-hero.jpg',
      titled: false,
      logo: 'data://covers/pc-elden-ring-logo.png',
      keyed: false,
      sources: ART_SOURCES,
    }
    expect(await fetchHero({ data })).toEqual(hero)
    expect(saved('data://heroes.json')).toEqual({ 'pc-elden-ring': hero })
    expect(askedOf('storesearch')).toHaveLength(1)
  })

  it('looks again for what an older list of sources did not have, and only for that', async () => {
    const file = 'data://covers/pc-elden-ring-hero.jpg'
    files.set('data://heroes.json', JSON.stringify({ 'pc-elden-ring': { file, keyed: false } }))
    web.set('term=Elden Ring', '{"items":[{"id":1,"name":"ELDEN RING"}]}')
    const data = { system: 'pc', title: 'Elden Ring', key: '' } as const
    const hero = { file, logo: null, keyed: false, sources: ART_SOURCES }
    expect(await fetchHero({ data })).toEqual(hero)
    expect(askedOf('library_hero')).toHaveLength(0)
    expect(askedOf('logo.png')).toHaveLength(1)
    await fetchHero({ data })
    expect(askedOf('logo.png')).toHaveLength(1)
  })

  it('finds a PlayStation 5 exclusive on the PlayStation Store', async () => {
    playStation('Astro Bot', product('ASTRO BOT', 'PS5', 'astro'))
    web.set(`${SMALLER}/astro-10.png?w=600`, jpg)
    web.set(`${SMALLER}/astro-12.png?w=1280`, jpg)
    const data = { system: 'ps5', title: 'Astro Bot', key: '' } as const
    expect(await fetchScan({ data })).toBe('data://covers/ps5-astro-bot.jpg')
    expect(saved(INDEX)).toEqual({
      '#sources': String(ART_SOURCES),
      'ps5-astro-bot': 'data://covers/ps5-astro-bot.jpg',
    })
    expect(await fetchHero({ data })).toMatchObject({
      file: 'data://covers/ps5-astro-bot-hero.jpg',
      logo: null,
    })
    expect(askedOf('tumbler')).toHaveLength(1)
    expect(askedOf(SONY)).toHaveLength(0)
    expect(await searchCovers({ data })).toEqual([
      expect.objectContaining({ source: 'Box scan' }),
      {
        url: `${SMALLER}/astro-10.png?w=600`,
        preview: `${SMALLER}/astro-10.png?w=300`,
        source: 'PlayStation Store',
      },
    ])
  })

  it("finds libretro's logo, also through a link to the same one of another region", async () => {
    web.set('Named_Logos/Mario Kart 64 (USA).png', 'Mario Kart 64 (Europe).png')
    web.set('Named_Logos/Mario Kart 64 (Europe).png', png)
    const hero = await fetchHero({ data: { system: 'n64', title: 'Mario Kart 64', key: '' } })
    expect(hero.logo).toBe('data://covers/n64-mario-kart-64-logo.png')
  })

  it('finds a file of the archive that is not named in the usual way, and asks only for that', async () => {
    const file = 'Named_Logos/Sonic Adventure (USA) (En,Ja,Fr,De,Es).png'
    web.set(file, png)
    const hero = await fetchHero({
      data: { system: 'dreamcast', title: 'Sonic Adventure', key: '' },
    })
    expect(hero.logo).toBe('data://covers/dreamcast-sonic-adventure-logo.png')
    expect(askedOf('Named_Logos')).toHaveLength(1)
  })

  it("takes a logo from the game's page on a Wikipedia that shows it there", async () => {
    const page = (title: string, pageimage: string, source: string) =>
      JSON.stringify({ query: { pages: { 1: { title, pageimage, thumbnail: { source } } } } })
    const from = 'https://thumb.wikimedia.org/a/500px-Super_Mario_Odyssey_Logo.png'
    web.set(
      'fr.wikipedia.org',
      page('Super Mario Odyssey', 'Super_Mario_Odyssey_Logo.png', `${from}?utm_source=x`),
    )
    web.set(from, pngOf(6))
    const data = { system: 'switch', title: 'SUPER MARIO ODYSSEY', key: '' } as const
    expect(await fetchHero({ data })).toMatchObject({
      logo: 'data://covers/switch-super-mario-odyssey-logo.png',
    })
    // The page is not found by a title all in capitals.
    expect(askedOf('fr.wikipedia.org')[0]).toContain('Super%20Mario%20Odyssey')
    expect(asked.at(-1)).toBe(from)

    // A logo on a white sheet is no better than the title.
    resetSources()
    files.clear()
    web.set(from, pngOf(2))
    expect((await fetchHero({ data })).logo).toBeNull()
  })

  it('looks for the page of a game that is called something else there', async () => {
    const from = 'https://thumb.wikimedia.org/a/500px-Infamous_Second_Son_Logo.png'
    const about = (title: string, ...images: string[]) => ({
      title,
      images: images.map((name) => ({ title: `Fichier:${name}` })),
    })
    const pages = {
      1: about('Infamous (jeu vidéo)', 'Infamous Second Son Logo.png'),
      2: about('Infamous: Second Son', 'Logo disambig.svg', 'Infamous Second Son Logo.png'),
    }
    web.set('generator=search', JSON.stringify({ query: { pages } }))
    const thumburl = `${from}?utm_source=x`
    web.set(
      'titles=File:Infamous',
      JSON.stringify({ query: { pages: { 7: { imageinfo: [{ url: 'x', thumburl }] } } } }),
    )
    web.set(from, pngOf(6))
    const look = (title: string) => fetchHero({ data: { system: 'ps4', title, key: '' } })
    expect((await look('inFAMOUS Second Son')).logo).toContain('infamous-second-son-logo')
    expect(asked.at(-1)).toBe(from)
    // Another game's page may be found too, and is no help.
    expect((await look('Infamous 2')).logo).toBeNull()
  })

  it('writes a title in capitals the way the name of a page is written', async () => {
    const key = ''
    await fetchHero({ data: { system: 'ps4', title: 'SHADOW OF THE COLOSSUS', key } })
    expect(askedOf('de.wikipedia.org')[0]).toContain('Shadow%20of%20the%20Colossus')
    await fetchHero({ data: { system: 'ps4', title: 'DEVIL MAY CRY: THE END', key } })
    expect(askedOf('de.wikipedia.org')[1]).toContain('Devil%20May%20Cry%3A%20The%20End')
  })

  it('asks Wikipedia about the next games too, and rests when that was too much', async () => {
    const picture = (name: string) => `https://thumb.wikimedia.org/${name}`
    const page = (title: string, file: string) => ({
      title,
      pageimage: file,
      thumbnail: { source: picture(file) },
    })
    web.set(
      'fr.wikipedia.org',
      JSON.stringify({
        query: {
          redirects: [{ from: 'Splatoon 3', to: 'Splatoon trois' }],
          pages: {
            1: page('Metroid Dread', 'Metroid_Dread_Logo.svg'),
            2: page('Splatoon trois', 'Splatoon_3_logo.png'),
          },
        },
      }),
    )
    web.set(picture('Metroid_Dread_Logo.svg'), pngOf(6))
    web.set(picture('Splatoon_3_logo.png'), pngOf(6))
    const [system, key, ahead] = ['switch', '', ['Metroid Dread', 'Splatoon 3']] as const
    const look = (title: string) => fetchHero({ data: { system, title, key, ahead: [...ahead] } })
    expect((await look('Metroid Dread')).logo).toContain('metroid-dread-logo')
    expect((await look('Splatoon 3')).logo).toContain('splatoon-3-logo')
    expect(askedOf('fr.wikipedia.org')).toHaveLength(1)

    busy.push('wikipedia.org')
    expect(await look('Pikmin 4')).toMatchObject({ logo: null, sources: 0, later: true })
    const before = askedOf('wikipedia.org').length
    expect(await look('Super Mario Odyssey')).toMatchObject({ later: true })
    expect(askedOf('wikipedia.org')).toHaveLength(before)
    busy.length = 0
    now += 31_000
    expect(await look('Pikmin 4')).not.toHaveProperty('later')
    expect(askedOf('wikipedia.org').length).toBeGreaterThan(before)
  })

  it('takes the box from Wikipedia when no archive has it, and not a logo or another page', async () => {
    const at = 'https://upload.wikimedia.org/wikipedia/en/3/3c/'
    const page = (title: string, file: string, about: string) => ({
      title,
      pageimage: file,
      thumbnail: { source: `${at}${file}?utm_source=x`, width: 256, height: 325 },
      pageprops: { 'wikibase-shortdesc': about },
    })
    const show = (...pages: object[]) =>
      web.set('en.wikipedia.org', JSON.stringify({ query: { pages: { ...pages } } }))
    web.set(`${at}Halo_3_final_boxshot.JPG`, jpg)
    show(page('Halo 3', 'Halo_3_final_boxshot.JPG', '2007 video game'))
    const look = (title: string) => fetchScan({ data: { system: 'xbox360', title } })
    expect(await look('Halo 3')).toContain('halo-3')
    show(page('Fable (video game)', 'Fable_logo.png', '2004 video game'))
    expect(await look('Fable')).toBeNull()
    show(page('Journey', 'A_long_road.jpg', 'Travel from one place to another'))
    expect(await look('Journey')).toBeNull()
  })

  it('knows the logo of this very game by the name of the file', () => {
    expect(isLogoOf('Patapon', 'Patapon (jeu vidéo)', 'Logo_du_jeu_"Patapon".png')).toBe(true)
    expect(isLogoOf('Splatoon 3', 'Splatoon 3', 'Splatoon_3.svg')).toBe(true)
    expect(isLogoOf('Persona 5 Royal', 'Persona 5', 'Persona_5_logo.svg')).toBe(false)
    expect(isLogoOf('Wii Sports', 'Wii Sports', 'Duo_playing_Wii_Sports.png')).toBe(false)
    expect(isLogoOf('Daxter', 'Daxter', 'Daxter-logo.jpg')).toBe(false)
    const arceus = 'Pokemon_Legends_Arceus_logo_FR.png'
    expect(isLogoOf('Pokémon Legends: Arceus', 'Légendes Pokémon : Arceus', arceus)).toBe(false)
  })

  it('takes a logo from a page only when it is named after this very game', () => {
    const colossus = 'SHADOW OF THE COLOSSUS'
    expect(isNamedLogoOf(colossus, 'Shadow_of_the_Colossus_(2018)_Logo.png')).toBe(true)
    expect(isNamedLogoOf(colossus, 'Shadow of the Colossus Logo.gif')).toBe(false)
    expect(isNamedLogoOf(colossus, 'Shadow of the Colossus.png')).toBe(false)
    expect(isNamedLogoOf('God of War Sons of Sparta', 'God of War Logo.png')).toBe(false)
    expect(isNamedLogoOf('God of War Sons of Sparta', 'Logo disambig.svg')).toBe(false)
  })

  it('can tell whether a PNG may have a clear background', () => {
    const tRNS = [...'tRNS'].map((c) => c.charCodeAt(0))
    const clear = [pngOf(4), pngOf(6), pngOf(3, ...tRNS)]
    expect(clear.map(isClear)).toEqual([true, true, true])
    expect([pngOf(0), pngOf(2), pngOf(3), jpg].map(isClear)).toEqual([false, false, false, false])
  })

  it('follows no link to another folder', async () => {
    web.set('Named_Logos/Mario Kart 64 (USA).png', '../../../other/x.png')
    await fetchHero({ data: { system: 'n64', title: 'Mario Kart 64', key: '' } }).catch(() => {})
    expect(asked.some((url) => url.includes('other'))).toBe(false)
  })

  it('asks nobody from a console until that is switched on, and then everybody', async () => {
    platform = 'ps5'
    files.set('data://covers.json', '{"#sources":"4","ps5-stray":"data://covers/ps5-stray.jpg"}')
    web.set('term=Hades', '{"items":[{"id":7,"name":"Hades"}]}')
    web.set('apps/7/', jpg)
    const data = { system: 'ps5', title: 'Hades', key: '' } as const
    for (const look of [fetchScan, fetchHero, searchCovers]) {
      await expect(look({ data })).rejects.toThrow('off in Settings')
    }
    const chosen = { data: { id: 'PPSA01234', url: 'https://x.com/a.png' } }
    await expect(saveCover(chosen)).rejects.toThrow('off in Settings')
    expect(asked).toEqual([])
    // What was found before is still there.
    expect(await fetchScan({ data: { system: 'ps5', title: 'Stray' } })).toContain('stray')

    files.set('data://settings.json', '{"onlineArt":true}')
    expect(await fetchScan({ data })).toBe('data://covers/ps5-hades.jpg')
  })

  it("asks nothing of PlayStation's own sites from a console", async () => {
    platform = 'ps5'
    files.set('data://settings.json', '{"onlineArt":true}')
    playStation('Astro Bot', product('Astro Bot', 'PS5', 'astro'))
    web.set('term=Astro Bot', '{"items":[{"id":7,"name":"Astro Bot"}]}')
    web.set('apps/7/library_hero.jpg', jpg)
    const data = { system: 'ps5', title: 'Astro Bot', key: '' } as const
    await fetchScan({ data })
    await searchCovers({ data })
    // What the others say is all there is to know, so it is not asked again.
    expect(await fetchHero({ data })).toMatchObject({ logo: null, sources: ART_SOURCES })
    expect(saved('data://heroes.json')).toMatchObject({
      'ps5-astro-bot': { file: 'data://covers/ps5-astro-bot-hero.jpg', sources: ART_SOURCES },
    })
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.filter((url) => /playstation\.(com|net)/.test(url))).toEqual([])
    await expect(
      saveCover({ data: { id: 'PPSA01234', url: 'https://image.api.playstation.com/a.png' } }),
    ).rejects.toThrow('gate')
  })

  it("takes the store's own picture when there is no smaller copy, and narrower art", async () => {
    playStation('Bloodborne', product('Bloodborne™', 'PS4™', 'blood', [10, 13]))
    web.set(`${SONY}/blood-10.png`, png)
    web.set(`${SONY}/blood-13.png`, png)
    const data = { system: 'ps4', title: 'Bloodborne', key: '' } as const
    expect(await fetchScan({ data })).toBe('data://covers/ps4-bloodborne.png')
    expect(await fetchHero({ data })).toMatchObject({
      file: 'data://covers/ps4-bloodborne-hero.png',
    })
    expect(askedOf('Named_Boxarts')).not.toHaveLength(0)
    expect(askedOf('Named_Logos'), 'libretro has none for this console').toHaveLength(0)
  })

  it("reads past the consoles in a store name, and prefers this console's edition", async () => {
    playStation(
      'Elden Ring',
      product('ELDEN RING NIGHTREIGN', 'PS5', 'night'),
      product('ELDEN RING Shadow of the Erdtree PS4 & PS5', 'PS5', 'erdtree'),
      product('ELDEN RING', 'PS4™', 'old'),
      product('ELDEN RING PS4 & PS5', 'PS5', 'new'),
    )
    web.set(`${SMALLER}/new-10.png?w=600`, jpg)
    web.set(`${SMALLER}/old-10.png?w=600`, png)
    const game = { title: 'Elden Ring', key: '' } as const
    expect(await fetchScan({ data: { ...game, system: 'ps5' } })).toBe(
      'data://covers/ps5-elden-ring.jpg',
    )
    // The box scans for this console are asked first, and have none.
    expect(await fetchScan({ data: { ...game, system: 'ps4' } })).toBe(
      'data://covers/ps4-elden-ring.png',
    )
    expect(askedOf('/old-10.png')).toHaveLength(1)
  })

  it("finds a Switch 2 game at Nintendo, this system's edition first", async () => {
    const zelda = 'The Legend of Zelda: Breath of the Wild'
    const docs = [
      { title: 'The Legend of Zelda', system_names_txt: ['Wii U'], image_url: '//n.test/nes.jpg' },
      { title: zelda, system_names_txt: ['Nintendo Switch'], image_url: 'https://n.test/one.jpg' },
      {
        title: `${zelda} – Nintendo Switch 2 Edition`,
        system_names_txt: ['Nintendo Switch 2'],
        image_url_sq_s: '//n.test/two.jpg',
      },
    ]
    web.set(`nintendo-europe.com/en/select?q=${zelda}&`, JSON.stringify({ response: { docs } }))
    web.set('https://n.test/two.jpg', jpg)
    web.set('https://n.test/one.jpg', png)
    const data = { system: 'switch2', title: zelda, key: '' } as const
    const cover = 'data://covers/switch2-legend-of-zelda-breath-of-wild.jpg'
    expect(await fetchScan({ data })).toBe(cover)
    expect(await searchCovers({ data })).toEqual([
      { url: 'https://n.test/two.jpg', preview: 'https://n.test/two.jpg', source: 'Nintendo' },
    ])
    // Any system's picture is better than none.
    expect(await fetchScan({ data: { ...data, system: 'wiiu' } })).toMatch(/^data:.+\.png$/)
  })

  it('asks again for the misses of an older list of sources, and keeps its covers', async () => {
    const mario = 'data://covers/n64-super-mario-64.png'
    const old = { 'n64-super-mario-64': mario, 'ps5-astro-bot': null, 'ps5-no-such-game': null }
    files.set(INDEX, JSON.stringify(old))
    expect(await savedCovers()).toEqual({ 'n64-super-mario-64': mario })
    expect(await fetchScan({ data: { system: 'n64', title: 'Super Mario 64' } })).toBe(mario)
    expect(asked).toHaveLength(0)

    playStation('Astro Bot', product('ASTRO BOT', 'PS5', 'astro'))
    web.set(`${SMALLER}/astro-10.png?w=600`, jpg)
    const astro = 'data://covers/ps5-astro-bot.jpg'
    expect(await fetchScan({ data: { system: 'ps5', title: 'Astro Bot' } })).toBe(astro)
    expect(saved(INDEX)).toEqual({
      '#sources': String(ART_SOURCES),
      'n64-super-mario-64': mario,
      'ps5-astro-bot': astro,
    })

    // Misses made with this list of sources stay.
    expect(await fetchScan({ data: { system: 'ps5', title: 'No Such Game' } })).toBeNull()
    expect(await savedCovers()).toMatchObject({ 'ps5-no-such-game': null })
    const before = asked.length
    await fetchScan({ data: { system: 'ps5', title: 'No Such Game' } })
    expect(asked).toHaveLength(before)
  })

  it('asks a source that cannot be reached once, and does not remember what it missed', async () => {
    blocked.push('store.playstation.com')
    const one = { system: 'ps5', title: 'Blocked One', key: '' } as const
    const two = { system: 'ps5', title: 'Blocked Two', key: '' } as const
    expect(await fetchScan({ data: one })).toBeNull()
    expect(await fetchScan({ data: two })).toBeNull()
    expect(await fetchHero({ data: one })).toEqual({
      file: null,
      logo: null,
      keyed: false,
      sources: ART_SOURCES,
    })
    expect(askedOf('store.playstation.com')).toHaveLength(1)
    expect(askedOf('storesearch')).toHaveLength(2)
    expect(files.size).toBe(0)

    // What another source has is still saved, and asked again for the rest.
    web.set('term=Blocked Two', '{"items":[{"id":7,"name":"Blocked Two"}]}')
    web.set('apps/7/logo.png', png)
    resetSources()
    const logo = 'data://covers/ps5-blocked-two-logo.png'
    expect(await fetchHero({ data: two })).toEqual({
      file: null,
      logo,
      keyed: false,
      sources: ART_SOURCES,
    })
    expect(saved('data://heroes.json')).toEqual({
      'ps5-blocked-two': { file: null, logo, keyed: false, sources: 0 },
    })

    // The picker tries again, and shows what the others have.
    blocked.length = 0
    playStation('Blocked One', product('Blocked One', 'PS5', 'one'))
    expect(await searchCovers({ data: one })).toMatchObject([{ source: 'PlayStation Store' }])
    blocked.push('store.steampowered.com')
    expect(await searchCovers({ data: one })).toMatchObject([{ source: 'PlayStation Store' }])
  })

  it('goes by the miss for now when only SteamGridDB answers', async () => {
    blocked.push('store.steampowered.com', 'store.playstation.com', 'wiki')
    web.set('search/autocomplete/Blocked', '{"data":[]}')
    const data = { system: 'ps5', title: 'Blocked', key: 'good' } as const
    expect(await fetchHero({ data })).toMatchObject({ file: null, keyed: true })
    expect(files.size).toBe(0)
    await expect(fetchHero({ data: { ...data, key: '' } })).rejects.toThrow('offline')
  })

  describe('a logo from Wikimedia', () => {
    const entry = (claims: Record<string, unknown[]>) =>
      JSON.stringify({
        entities: {
          Q1: {
            claims: Object.fromEntries(
              Object.entries(claims).map(([id, values]) => [
                id,
                values.map((value) => ({ mainsnak: { datavalue: { value } } })),
              ]),
            ),
          },
        },
      })
    const file = (name: string) => {
      const at = `https://upload.wikimedia.org/wikipedia/commons/1/12/${name}`
      const thumburl = `https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/${name}/500px-${name}.png`
      web.set(
        `titles=File:${name}`,
        JSON.stringify({ query: { pages: { 7: { imageinfo: [{ url: at, thumburl }] } } } }),
      )
      web.set(`/500px-${name}`, png)
      return at
    }
    const game = { data: { system: 'switch', title: 'Splatoon 3', key: '' } } as const

    it('is found by the entry of the game, and marked when it is all black', async () => {
      web.set('wbgetentities', entry({ P400: [{ id: 'Q19610114' }], P154: ['Splatoon.svg'] }))
      const drawing = file('Splatoon.svg')
      web.set(drawing, '<svg><path fill="none" d=""/><path d=""/></svg>')
      expect((await fetchHero(game)).logo).toBe('data://covers/switch-splatoon-3-logo--ink.png')
    })

    it('keeps the colours it has', async () => {
      web.set('wbgetentities', entry({ P400: [{ id: 'Q19610114' }], P154: ['Splatoon.svg'] }))
      web.set(file('Splatoon.svg'), '<svg><path style="fill:#e60012"/></svg>')
      expect((await fetchHero(game)).logo).toBe('data://covers/switch-splatoon-3-logo.png')
    })

    it('is never taken from what is no game, or from a photograph', async () => {
      web.set('wbgetentities', entry({ P154: ['Splatoon.svg'] }))
      file('Splatoon.svg')
      expect((await fetchHero(game)).logo).toBeNull()
      expect(askedOf('commons.wikimedia.org')).toEqual([])
      expect(isBlack('<svg><path fill="#231F20"/></svg>')).toBe(true)
      expect(isBlack('<svg><path fill="url(#a)"/></svg>')).toBe(false)
      expect(isBlack('<svg><path fill="white"/></svg>')).toBe(false)
    })
  })

  it('takes a scan of the printed box first, under any spelling of the title', async () => {
    web.set('/red-dead-redemption-ii--', jpg)
    web.set('term=Red Dead Redemption 2', '{"items":[{"id":1,"name":"Red Dead Redemption 2"}]}')
    web.set('apps/1/library_600x900', jpg)
    const data = { system: 'ps4', title: 'Red Dead Redemption 2', key: '' } as const
    expect(await fetchScan({ data })).toBe('data://covers/ps4-red-dead-redemption-2--box.jpg')
    expect(asked).toHaveLength(1)
    // Tied to one commit, so that the picture stays what it was.
    expect(asked[0]).toMatch(/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//)
    const choices = await searchCovers({ data })
    expect(choices.map((choice) => choice.source)).toEqual(['Box scan', 'Steam'])
  })

  it('marks a scan from libretro too, and no other picture', async () => {
    web.set('Named_Boxarts/Some Game (USA).png', png)
    const data = { system: 'ps4', title: 'Some Game' } as const
    expect(await fetchScan({ data })).toBe('data://covers/ps4-some-game--box.png')
    web.set('term=Another Game', '{"items":[{"id":3,"name":"Another Game"}]}')
    web.set('apps/3/library_600x900', jpg)
    expect(await fetchScan({ data: { system: 'ps4', title: 'Another Game' } })).toBe(
      'data://covers/ps4-another-game.jpg',
    )
  })

  it('never takes the box of another game, or of another system', async () => {
    const boxes = async (system: 'ps5' | 'ps4' | 'switch2', title: string) =>
      (await searchCovers({ data: { system, title, key: '' } })).map((c) => c.url.split('/').at(-2))
    expect(await boxes('ps5', 'Spider-Man')).toEqual([])
    expect(await boxes('switch2', 'Astro Bot')).toEqual([])
    expect(await boxes('ps5', "Marvel's Spider-Man 2")).toEqual([
      expect.stringMatching(/^marvels-spider-man-2--/),
    ])
    expect(await boxes('ps4', 'Spider-Man')).toEqual([
      expect.stringMatching(/^marvels-spider-man--/),
    ])
  })

  it('looks again for a miss that there is a box scan of now', async () => {
    files.set(INDEX, JSON.stringify({ '#sources': String(ART_SOURCES), 'ps5-astro-bot': null }))
    expect(await savedOutdated()).toEqual(['ps5-astro-bot'])
    web.set('/astro-bot--', jpg)
    const data = { system: 'ps5', title: 'Astro Bot' } as const
    expect(await fetchScan({ data })).toBe('data://covers/ps5-astro-bot--box.jpg')
  })

  it('does not take a remaster for another game of that name', async () => {
    const data = { system: 'ps4', title: 'Call of Duty: Modern Warfare', key: '' } as const
    expect(await searchCovers({ data })).toEqual([])
  })

  it('does not ask Steam for the box of an old game, which may be a remake there', async () => {
    web.set('term=Resident Evil 2', '{"items":[{"id":2,"name":"Resident Evil 2"}]}')
    web.set('apps/2/library_600x900', jpg)
    expect(await fetchScan({ data: { system: 'ps1', title: 'Resident Evil 2' } })).toBeNull()
  })

  it('asks the store in words only, and holds no title against it', async () => {
    playStation('Ratchet Clank Rift Apart', {
      name: 'Ratchet & Clank: Rift Apart',
      images: [{ type: 10, url: 'https://image.api.playstation.com/ratchet.png' }],
    })
    web.set('ratchet.png', png)
    // Steam refuses this one as a bad question; the games after it are still looked for.
    await fetchScan({ data: { system: 'other', title: '100% Orange Juice' } })
    const choices = await searchCovers({
      data: { system: 'ps5', title: 'Ratchet & Clank: Rift Apart', key: '' },
    })
    expect(choices.map((choice) => choice.source)).toContain('PlayStation Store')
    web.set('term=Hades', '{"items":[{"id":3,"name":"Hades"}]}')
    web.set('apps/3/library_600x900', jpg)
    expect(await fetchScan({ data: { system: 'other', title: 'Hades' } })).not.toBeNull()
  })

  it("takes only the game itself from SteamGridDB, and shows the others' covers without it", async () => {
    web.set('/search/autocomplete/Obscure', '{"data":[{"id":9,"name":"Something Else"}]}')
    web.set('/heroes/game/9', '{"data":[{"url":"https://x.com/9.jpg"}]}')
    web.set('https://x.com/9.jpg', jpg)
    const hero = await fetchHero({ data: { system: 'n64', title: 'Obscure', key: 'k' } })
    expect(hero.file).toBeNull()

    blocked.push('steamgriddb.com')
    const data = { system: 'ps5', title: 'Astro Bot', key: 'mistyped' } as const
    expect((await searchCovers({ data })).map((choice) => choice.source)).toEqual(['Box scan'])
  })

  it('saves a chosen cover for a game in any script, unless it is far too large', async () => {
    web.set('https://x.com/cover.png', png)
    expect(
      await saveCover({ data: { id: 'n64:ポケモン', url: 'https://x.com/cover.png' } }),
    ).toMatch(/^data:\/\/covers\/own-n64-.*\.png$/)
    const huge = new Uint8Array(7 << 20)
    huge.set(png)
    web.set('https://x.com/huge.png', huge)
    const data = { id: 'n64:a', url: 'https://x.com/huge.png' }
    await expect(saveCover({ data })).rejects.toThrow('too large')
    // A small file that unpacks to 1.6 gigabytes.
    const bomb = new Uint8Array(64)
    bomb.set(png)
    new DataView(bomb.buffer).setUint32(16, 20000)
    new DataView(bomb.buffer).setUint32(20, 20000)
    web.set('https://x.com/huge.png', bomb)
    await expect(saveCover({ data })).rejects.toThrow('too large')
  })

  it('replaces an older cover with a box scan, and keeps it until then', async () => {
    const old = 'data://covers/ps5-astro-bot.jpg'
    const other = 'data://covers/ps5-no-such-game.jpg'
    const index = { '#sources': '2', 'ps5-astro-bot': old, 'ps5-no-such-game': other }
    files.set(INDEX, JSON.stringify(index))
    files.set(old, jpg)
    const data = { system: 'ps5', title: 'Astro Bot' } as const

    blocked.push('raw.githubusercontent.com')
    expect(await savedOutdated()).toEqual(['ps5-astro-bot'])
    expect(asked).toHaveLength(0)
    expect(await fetchScan({ data })).toBe(old)
    expect(asked).toHaveLength(1)
    expect(await savedCovers()).toHaveProperty('ps5-astro-bot', old)
    expect(await savedOutdated()).toEqual(['ps5-astro-bot'])

    // The next time the app is started.
    resetSources()
    blocked.length = 0
    web.set('/astro-bot--', jpg)
    const scan = 'data://covers/ps5-astro-bot--box.jpg'
    expect(await fetchScan({ data })).toBe(scan)
    expect(await savedCovers()).toEqual({ 'ps5-astro-bot': scan, 'ps5-no-such-game': other })
    expect(files.has(old), 'nothing piles up').toBe(false)
    expect(await savedOutdated()).toEqual([])
    const before = asked.length
    expect(await fetchScan({ data })).toBe(scan)
    expect(asked).toHaveLength(before)
  })

  it("takes the wide picture and logo from the game's own page, asked once", async () => {
    playStation(
      'Marvels Spider-Man 2',
      { ...product('Marvel’s Spider-Man 2', 'PS4™', 'old'), id: 'EP1-OLD' },
      { ...product('Marvel’s Spider-Man 2', 'PS5', 'new', [10]), id: 'EP1-NEW' },
    )
    const image = 'https://image.api.playstation.com/vulcan/ap'
    productPage('EP1-NEW', {
      MASTER: `${image}/master.png`,
      GAMEHUB_COVER_ART: `${image}/hub.jpg`,
      LOGO: `${image}/logo.png`,
    })
    web.set(`${image}/hub.jpg?w=1920`, jpg)
    web.set(`${image}/logo.png?w=720`, png)
    const data = { system: 'ps5', title: "Marvel's Spider-Man 2", key: '' } as const
    expect(await fetchHero({ data })).toEqual({
      file: 'data://covers/ps5-marvels-spider-man-2-hero.jpg',
      titled: false,
      logo: 'data://covers/ps5-marvels-spider-man-2-logo.png',
      keyed: false,
      sources: ART_SOURCES,
    })
    expect(Object.keys(await savedHeroes())).toEqual(['ps5-marvels-spider-man-2'])
    // The search, the page and the two pictures.
    expect(asked).toHaveLength(4)
  })

  it("falls back to the store's search when a product page cannot be read", async () => {
    playStation('Bloodborne', { ...product('Bloodborne™', 'PS4™', 'blood'), id: 'EP1-BLOOD' })
    web.set(`${SMALLER}/blood-12.png?w=1280`, jpg)
    blocked.push('/en-gb/product/')
    const data = { system: 'ps4', title: 'Bloodborne', key: '' } as const
    expect(await fetchHero({ data })).toMatchObject({
      file: 'data://covers/ps4-bloodborne-hero.jpg',
      logo: null,
    })
    // The logo is asked for again next time.
    expect(await savedHeroes()).toMatchObject({ 'ps4-bloodborne': { sources: 0 } })
    expect(askedOf('/product/')).toHaveLength(1)
  })

  it("takes Nintendo's wide picture, a JPEG when there is one, and nothing too large", async () => {
    const nintendo = (title: string, wide: Record<string, string>) => {
      const docs = [{ title, system_names_txt: ['Nintendo Switch 2'], ...wide }]
      web.set(`select?q=${title}&`, JSON.stringify({ response: { docs } }))
    }
    nintendo('Mario Kart World', {
      image_url_h16x9_s: 'https://n.test/16x9_image500w.png',
      image_url_h2x1_s: '//n.test/2x1_image500w.jpg',
    })
    web.set('https://n.test/16x9_image1600w.png', png)
    web.set('https://n.test/2x1_image1600w.jpg', jpg)
    const kart = { system: 'switch2', title: 'Mario Kart World', key: '' } as const
    expect(await fetchHero({ data: kart })).toMatchObject({
      file: 'data://covers/switch2-mario-kart-world-hero.jpg',
    })
    expect(askedOf('16x9')).toHaveLength(0)

    nintendo('Huge Game', { image_url_h16x9_s: 'https://n.test/huge_image500w.png' })
    const huge = new Uint8Array((6 << 20) + 1)
    huge.set(png)
    web.set('https://n.test/huge_image1600w.png', huge)
    const data = { system: 'switch2', title: 'Huge Game', key: '' } as const
    expect(await fetchHero({ data })).toMatchObject({ file: null })
    expect(askedOf('huge_image1600w')).toHaveLength(1)
  })

  it('gives up after ten seconds, and asks for the rest another time', async () => {
    silent.push('raw.githubusercontent.com', 'steampowered.com', 'playstation.com')
    const start = now
    const data = { system: 'ps4', title: 'Slow Game' } as const
    await expect(fetchScan({ data })).rejects.toThrow('offline')
    expect(waits).toEqual([4000, 4000, 2000])
    expect(now - start).toBe(10_000)
    expect(files.size).toBe(0)

    // The shop only ran out of time, so it is asked again; the others are left alone.
    silent.length = 0
    playStation('Slow Game', product('Slow Game', 'PS4', 'slow'))
    web.set(`${SMALLER}/slow-10.png?w=600`, jpg)
    expect(await fetchScan({ data })).toBe('data://covers/ps4-slow-game.jpg')
    expect(askedOf('storesearch')).toHaveLength(1)
  })

  it('refuses to save anything that is not a picture', async () => {
    web.set('evil.png', '<html>')
    const url = 'https://x.test/evil.png'
    await expect(saveCover({ data: { id: 'PPSA1', url } })).rejects.toThrow('not a JPEG or PNG')
  })
})
