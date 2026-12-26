import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string | Uint8Array>()
const web = new Map<string, Uint8Array | string>()
const asked: string[] = []
let online = true
/** Hosts that do not answer, as on a console that blocks them. */
const blocked: string[] = []

vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) => files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string | Uint8Array }) => {
      files.set(path, data)
    },
    mkdir: async () => {},
  },
  http: {
    request: async ({ url }: { url: string }) => {
      asked.push(url)
      if (!online || blocked.some((host) => url.includes(host))) throw new Error('offline')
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

const { fetchHero, fetchScan, imageType, readFound, resetSources, saveCover, searchCovers } =
  await import('./covers')
const jpg = new Uint8Array([0xff, 0xd8, 1])
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])

beforeEach(() => {
  files.clear()
  web.clear()
  asked.length = 0
  online = true
  blocked.length = 0
  resetSources()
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
      logo: null,
      keyed: false,
      sources: 2,
    })
    expect(await searchCovers({ data: game })).toMatchObject([{ source: 'Steam' }])
  })

  it('falls back when SteamGridDB refuses the key', async () => {
    const data = { system: 'ps5', title: 'Refused', key: 'bad' } as const
    expect(await fetchHero({ data })).toEqual({ file: null, logo: null, keyed: true, sources: 2 })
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
      logo: 'data://covers/pc-elden-ring-logo.png',
      keyed: false,
      sources: 2,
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
    const hero = { file, logo: null, keyed: false, sources: 2 }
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
      '#sources': '2',
      'ps5-astro-bot': 'data://covers/ps5-astro-bot.jpg',
    })
    expect(await fetchHero({ data })).toMatchObject({
      file: 'data://covers/ps5-astro-bot-hero.jpg',
      logo: null,
    })
    expect(askedOf('tumbler')).toHaveLength(1)
    expect(askedOf(SONY)).toHaveLength(0)
    expect(await searchCovers({ data })).toEqual([
      {
        url: `${SMALLER}/astro-10.png?w=600`,
        preview: `${SMALLER}/astro-10.png?w=300`,
        source: 'PlayStation Store',
      },
    ])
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
    expect(await readFound()).toEqual({ 'n64-super-mario-64': mario })
    expect(await fetchScan({ data: { system: 'n64', title: 'Super Mario 64' } })).toBe(mario)
    expect(asked).toHaveLength(0)

    playStation('Astro Bot', product('ASTRO BOT', 'PS5', 'astro'))
    web.set(`${SMALLER}/astro-10.png?w=600`, jpg)
    const astro = 'data://covers/ps5-astro-bot.jpg'
    expect(await fetchScan({ data: { system: 'ps5', title: 'Astro Bot' } })).toBe(astro)
    expect(saved(INDEX)).toEqual({
      '#sources': '2',
      'n64-super-mario-64': mario,
      'ps5-astro-bot': astro,
    })

    // Misses made with this list of sources stay.
    expect(await fetchScan({ data: { system: 'ps5', title: 'No Such Game' } })).toBeNull()
    expect(await readFound()).toMatchObject({ 'ps5-no-such-game': null })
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
      sources: 2,
    })
    expect(askedOf('store.playstation.com')).toHaveLength(1)
    expect(askedOf('storesearch')).toHaveLength(2)
    expect(files.size).toBe(0)

    // What another source has is still saved, and asked again for the rest.
    web.set('term=Blocked Two', '{"items":[{"id":7,"name":"Blocked Two"}]}')
    web.set('apps/7/logo.png', png)
    resetSources()
    const logo = 'data://covers/ps5-blocked-two-logo.png'
    expect(await fetchHero({ data: two })).toEqual({ file: null, logo, keyed: false, sources: 2 })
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
    blocked.push('store.steampowered.com', 'store.playstation.com')
    web.set('search/autocomplete/Blocked', '{"data":[]}')
    const data = { system: 'ps5', title: 'Blocked', key: 'good' } as const
    expect(await fetchHero({ data })).toMatchObject({ file: null, keyed: true })
    expect(files.size).toBe(0)
    await expect(fetchHero({ data: { ...data, key: '' } })).rejects.toThrow('offline')
  })

  it('refuses to save anything that is not a picture', async () => {
    web.set('evil.png', '<html>')
    const url = 'https://x.test/evil.png'
    await expect(saveCover({ data: { id: 'PPSA1', url } })).rejects.toThrow('not a JPEG or PNG')
  })
})
