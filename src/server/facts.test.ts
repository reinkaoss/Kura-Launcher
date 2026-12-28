import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, string>()
const web = new Map<string, unknown>()
const asked: string[] = []
let platform = 'host'
let blocked: string[] = []

vi.mock('@prosperokit/native/server', () => ({
  system: { info: async () => ({ platform }) },
  fs: {
    exists: async ({ path }: { path: string }) => files.has(path),
    readFile: async ({ path }: { path: string }) =>
      path === 'data://settings.json' && platform === 'host'
        ? '{"onlineArt":true}'
        : files.get(path),
    writeFile: async ({ path, data }: { path: string; data: string }) => {
      files.set(path, data)
    },
  },
  http: {
    request: async ({ url }: { url: string }) => {
      asked.push(new URL(url).host)
      if (blocked.some((host) => url.includes(host))) throw new Error('offline')
      const hit = [...web].find(([part]) => decodeURIComponent(url).includes(part))?.[1]
      return {
        status: hit ? 200 : 404,
        body: new TextEncoder().encode(hit ? JSON.stringify(hit) : ''),
      }
    },
  },
}))
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const fn = { validator: () => fn, handler: (run: unknown) => run }
    return fn
  },
}))

const { resetSources } = await import('./covers')
const { fetchFacts, savedFacts } = await import('./facts')
const { FACT_RULES } = await import('../lib/facts')

const nintendo = (...docs: [title: string, on: string[], publisher?: string][]) =>
  web.set('searching.nintendo', {
    response: {
      docs: docs.map(([title, system_names_txt, publisher = 'Nintendo']) => ({
        title,
        system_names_txt,
        publisher,
        excerpt: `${title} by ${publisher}.`,
      })),
    },
  })
const steam = (name: string, short_description: string) => {
  web.set('storesearch', { items: [{ id: 7, name }] })
  web.set('appdetails', { 7: { success: true, data: { short_description } } })
}
const about = (title: string, system: 'ps5' | 'ps4' | 'n64' | 'psp' | 'media' = 'ps5') =>
  fetchFacts({ data: { system, title } })

describe('facts', () => {
  beforeEach(() => {
    files.clear()
    web.clear()
    asked.length = 0
    platform = 'host'
    blocked = []
    resetSources()
    web.set('storesearch', { items: [] })
    web.set('wikipedia', {})
  })

  const oot = 'The Legend of Zelda: Ocarina of Time'

  it("finds one of Nintendo's games in a package, the remake for the Switch first", async () => {
    nintendo([oot, ['Nintendo 64', 'Wii', 'Wii U']], [oot, ['Nintendo Switch 2']])
    expect((await about(oot)).system).toBe('switch2')
    expect((await about(oot, 'media')).system).toBe('switch2')
  })

  it('goes by the console a game was made for, not those it was sold on again', async () => {
    nintendo([
      'Super Mario World',
      ['New Nintendo 3DS', 'Super Nintendo Entertainment System', 'Wii'],
    ])
    expect((await about('Super Mario World')).system).toBe('snes')
  })

  it('leaves a game alone that is on PlayStation too', async () => {
    // Nintendo published it, and Steam sells it.
    nintendo(['Bayonetta', ['Nintendo Switch']])
    steam('Bayonetta', 'A witch.')
    expect((await about('Bayonetta', 'ps4')).system).toBeNull()
    // Somebody else published it.
    resetSources()
    nintendo(['Octopath Zero', ['Nintendo Switch'], 'SQUARE ENIX'])
    expect((await about('Octopath Zero')).system).toBeNull()
    // Sold in a box for the PS5.
    nintendo(['Returnal', ['Nintendo Switch']])
    expect((await about('Returnal')).system).toBeNull()
  })

  it('does not take a similar name for the same game', async () => {
    nintendo(['Mario Party Superstars', ['Nintendo Switch']])
    expect((await about('Mario Party')).system).toBeNull()
  })

  it('does not guess while it cannot be told whether Steam has the game', async () => {
    nintendo([oot, ['Nintendo 64']])
    blocked = ['steampowered']
    await expect(about(oot)).rejects.toThrow()
    expect(await savedFacts()).toEqual({})
  })

  it('takes a text from the shop, once', async () => {
    steam(
      'Balatro',
      'The poker roguelike. Balatro is a <b>deckbuilder</b> with jokers &amp; more to find.',
    )
    const fact = await about('Balatro')
    expect(fact.about).toBe(
      'The poker roguelike. Balatro is a deckbuilder with jokers & more to find.',
    )
    expect(fact.story).toBe(
      'The poker roguelike. Balatro is a deckbuilder with jokers & more to find.',
    )
    asked.length = 0
    expect(await about('Balatro')).toEqual(fact)
    expect(asked).toEqual([])
  })

  it('leaves out what the shop says about another version', async () => {
    steam('Bayonetta', 'A masterpiece finally comes to PC. Experience its stylish action.')
    expect((await about('Bayonetta')).about).toBe('Experience its stylish action.')
  })

  it('takes a text from Wikipedia when it is about the game, and says so', async () => {
    const page = (title: string, desc: string, extract: string) => ({
      title,
      extract,
      pageprops: { 'wikibase-shortdesc': desc },
    })
    web.set('wikipedia', {
      query: {
        pages: {
          1: page('Patapon', 'Japanese drum', 'A drum.'),
          2: page('Patapon 2', '2008 video game', 'The second.'),
          3: page(
            'Patapon (video game)',
            '2007 video game',
            'Patapon (Japanese: パタポン) is a 2007 rhythm game developed by Pyramid. It has drums.',
          ),
        },
      },
    })
    expect(await about('Patapon', 'psp')).toEqual({
      system: null,
      about: 'A 2007 rhythm game.',
      story: 'Patapon is a 2007 rhythm game developed by Pyramid. It has drums. (Wikipedia)',
      rules: FACT_RULES,
    })
    // An older game is not looked for on Steam, which may sell a remake.
    expect(asked).toEqual(['en.wikipedia.org'])
  })

  it('prefers what one does in a game to a line that only names its kind', async () => {
    const page = (extract: string) => ({
      query: {
        pages: {
          1: {
            title: 'Gravity Rush',
            extract,
            pageprops: { 'wikibase-shortdesc': '2012 video game' },
          },
        },
      },
    })
    web.set(
      'wikipedia',
      page(
        'Gravity Rush, known in Japan as Gravity Daze, is a 2012 action-adventure video game developed by Japan Studio. A remaster for players of the PlayStation 4 was released in 2015. In Gravity Rush, players control Kat, who can change how gravity affects them.',
      ),
    )
    expect(await fetchFacts({ data: { system: 'vita', title: 'Gravity Rush' } })).toMatchObject({
      about: 'Players control Kat, who can change how gravity affects them.',
    })
  })

  it('looks for no text when the app has its own', async () => {
    expect((await about('Super Mario 64', 'n64')).about).toBeNull()
    expect(asked).toEqual([])
  })

  it('asks nobody from a console until that is switched on', async () => {
    platform = 'ps5'
    await expect(about('Balatro')).rejects.toThrow('off in Settings')
    expect(asked).toEqual([])
  })
})
