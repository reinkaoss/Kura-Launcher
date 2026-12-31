import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let platform = 'ps5'
let settings: string | undefined
/** The console's own address in the home network. */
let own: string | null = null
const done = vi.fn(async (_: unknown) => ({ status: 200 }))
vi.mock('@prosperokit/native/server', () => ({
  fs: {
    exists: done,
    stat: done,
    readFile: async () => {
      if (settings === undefined) throw new Error('no such file')
      return settings
    },
    writeFile: done,
    mkdir: done,
    remove: done,
    rename: done,
  },
  http: { request: done },
  system: { info: async () => ({ platform }) },
  custom: {
    shelf: {
      address: async () => {
        if (own === 'broken') throw new Error('no socket')
        return { ip: own }
      },
    },
  },
}))

const { fs, http } = await import('./gate')

beforeEach(() => {
  done.mockClear()
  platform = 'ps5'
  own = null
  settings = '{"onlineArt":true}'
})

describe('files', () => {
  it('are kept in the folder of the app', async () => {
    await fs.writeFile({ path: 'data://edits.json', data: '{}' })
    await fs.remove({ path: 'data://covers/a..b.png' })
    expect(done).toHaveBeenCalledTimes(2)
  })

  it.each(['/data/etaHEN/config.ini', '/user/app/PPSA01234', 'app0://x', 'data://../x', ''])(
    'are never touched at %j',
    async (path) => {
      await expect(fs.writeFile({ path, data: '' })).rejects.toThrow('gate')
      await expect(fs.remove({ path })).rejects.toThrow('gate')
      await expect(fs.mkdir({ path })).rejects.toThrow('gate')
      await expect(fs.rename({ from: 'data://x', to: path })).rejects.toThrow('gate')
      await expect(fs.rename({ from: path, to: 'data://x' })).rejects.toThrow('gate')
      expect(done).not.toHaveBeenCalled()
    },
  )
})

describe('requests', () => {
  const websrv = 'http://127.0.0.1:8080'
  const mounts = 'http://127.0.0.1:10101/api/v1'

  it.each([
    ['GET', `${websrv}/fs/user/home/?fmt=json`],
    ['GET', `${websrv}/version`],
    ['POST', `${mounts}/games`],
    ['GET', `${mounts}/games/icon?title_id=PPSA01234`],
    ['GET', 'http://127.0.0.1:8097/pic/PPSA01234'],
    ['GET', 'https://store.steampowered.com/api/storesearch/?term=a..b'],
    ['GET', 'https://cdn2.steamgriddb.com/grid/1.png'],
  ] as const)('may ask: %s %s', async (method, url) => {
    await http.request({ method, url })
    expect(done).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['GET', `${websrv}/launch?titleId=PPSA01234`],
    ['GET', `${websrv}/hbldr?path=/data/x.elf`],
    ['GET', `${websrv}/fs/../launch?titleId=PPSA01234`],
    ['GET', `${websrv}/fs/%2e%2e/launch`],
    ['POST', `${websrv}/fs/data/x`],
    ['POST', `${mounts}/games/unmount`],
    ['POST', `${mounts}/config`],
    ['GET', `${mounts}/games/icon?title_id=PPSA01234&x=/data`],
    ['GET', `${mounts}/games/icon?title_id=../../config`],
    ['GET', 'http://127.0.0.1:8097/api/state'],
    ['POST', 'http://127.0.0.1:8097/api/quit'],
    ['POST', 'http://127.0.0.1:8097/pic/PPSA01234'],
    ['GET', 'http://127.0.0.1:8097/pic/../file/data/x'],
    ['GET', 'http://127.0.0.1:9021/'],
    ['GET', 'http://localhost:8080/fs/'],
    ['GET', 'https://localhost/x'],
    ['GET', 'https://127.0.0.1/x'],
    ['GET', 'https://192.168.1.5/x'],
    ['GET', 'https://nas.local/x'],
    ['GET', 'https://example.com@127.0.0.1/x'],
    ['POST', 'https://example.com/x'],
  ] as const)('may not: %s %s', async (method, url) => {
    await expect(http.request({ method, url })).rejects.toThrow('gate')
    expect(done).not.toHaveBeenCalled()
  })
})

describe('ShadowMountPlus by the address of the console', () => {
  const at = (ip: string) => `http://${ip}:10101/api/v1`

  it('may be asked the same questions, and no others', async () => {
    own = '192.168.0.5'
    await http.request({ method: 'POST', url: `${at(own)}/games` })
    await http.request({ url: `${at(own)}/games/icon?title_id=PPSA01234` })
    expect(done).toHaveBeenCalledTimes(2)
    for (const [method, url] of [
      ['POST', `${at(own)}/games/unmount`],
      ['POST', `${at(own)}/games/delete`],
      ['GET', `${at(own)}/games`],
      ['GET', 'http://192.168.0.5:8080/version'],
      ['GET', 'http://192.168.0.5:9021/'],
      ['POST', `${at('192.168.0.6')}/games`],
      ['POST', `${at('192.168.0.50')}/games`],
      ['POST', `${at('192.168.0.5')}/games?x=http://127.0.0.1:10101/api/v1/games`],
    ] as const)
      await expect(http.request({ method, url }), `${method} ${url}`).rejects.toThrow('gate')
    expect(done).toHaveBeenCalledTimes(2)
  })

  it.each([null, 'broken'])('is not asked while that is not known: %s', async (ip) => {
    own = ip
    await expect(
      http.request({ method: 'POST', url: `${at('192.168.0.5')}/games` }),
    ).rejects.toThrow('gate')
  })

  it('is not asked by the desktop preview', async () => {
    own = '192.168.0.5'
    platform = 'host'
    await expect(http.request({ method: 'POST', url: `${at(own)}/games` })).rejects.toThrow('gate')
  })
})

describe('the internet', () => {
  const url = 'https://store.steampowered.com/x'

  it.each([undefined, '{}', '{"onlineArt":false}', '{"onlineArt":"yes"}', '{"onlineArt":tr'])(
    'is not asked from a console with these settings: %s',
    async (text) => {
      settings = text
      await expect(http.request({ url })).rejects.toThrow('gate')
      expect(done).not.toHaveBeenCalled()
      // The console itself still is.
      await http.request({ url: 'http://127.0.0.1:8080/version' })
      expect(done).toHaveBeenCalledTimes(1)
    },
  )

  it('also requires explicit opt-in in the desktop preview', async () => {
    settings = undefined
    platform = 'host'
    await expect(http.request({ url })).rejects.toThrow('gate')
    settings = '{"onlineArt":true}'
    await http.request({ url })
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe("PlayStation's own sites", () => {
  it.each([
    'https://store.playstation.com/x',
    'https://image.api.playstation.com/x.png',
    'https://vulcan.dl.playstation.net/x.png',
    'https://PlayStation.com/x',
  ])('are asked on a desktop only: %s', async (url) => {
    await expect(http.request({ url })).rejects.toThrow('gate')
    expect(done).not.toHaveBeenCalled()
    platform = 'host'
    await http.request({ url })
    expect(done).toHaveBeenCalledTimes(1)
  })
})

/** Every source file below `dir` that is no test, by path. */
function sources(dir: string, kind: RegExp): Map<string, string> {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name).replaceAll('\\', '/'))
    .filter((path) => kind.test(path) && !/\.test\.tsx?$|\/target\//.test(path))
  return new Map(files.map((path) => [path, readFileSync(path, 'utf8')]))
}

/** The files whose text has `pattern` in it. */
const having = (files: Map<string, string>, pattern: RegExp) =>
  [...files].flatMap(([path, text]) => (pattern.test(text) ? [path] : [])).sort()

describe('the way around the gate', () => {
  const app = sources('src', /\.tsx?$/)
  // The tests of a Rust file come last in it, each in a module of its own.
  const rust = new Map(
    ['src', 'render/src', 'sound/src']
      .flatMap((dir) => [...sources(`native/shelf/${dir}`, /\.rs$/)])
      .map(([path, text]) => [path, text.split(/#\[cfg\(test\)\]\s*(?:pub )?mod \w+ \{/)[0] ?? '']),
  )

  it('is taken by nothing in the app', () => {
    const imports =
      /import\s*(\{[^}]*\b(fs|http)\b[^}]*\}|\*\s*as\s+\w+)\s*from\s*'@prosperokit\/native(\/server)?'/
    expect(having(app, imports)).toEqual(['src/server/gate.ts'])
    expect(
      having(app, /import\s*\{[^}]*\b(fs|http)\b[^}]*\}\s*from\s*'@prosperokit\/native\/client'/),
    ).toEqual([])
    expect(having(app, /native\.(fs|http)\./)).toEqual(['src/server/gate.ts'])
    expect(having(app, /(^|[^\w.])fetch\(|XMLHttpRequest|WebSocket/)).toEqual([])
  })

  it('is taken by the launcher alone, and only when a game is started', () => {
    expect(having(app, /custom\.launcher/)).toEqual(['src/routes/index.tsx'])
    expect(app.get('src/routes/index.tsx')?.match(/custom\.launcher/g)).toHaveLength(1)
    expect(having(rust, /launch\.elf/)).toEqual(['native/shelf/src/launcher.rs'])
  })

  it('is taken by the switch for opening by itself, to replace what that has started, and to start it again', () => {
    const home = 'native/shelf/src/home.rs'
    expect(having(rust, /home\.elf/)).toEqual([home])
    expect(having(rust, /9021|\bLOADER\b/)).toEqual([home, 'native/shelf/src/launcher.rs'])
    expect(having(app, /custom\.home/)).toEqual(['src/lib/home.ts'])
    expect(app.get('src/lib/home.ts')?.match(/custom\.home\.\w+/g)).toEqual([
      'custom.home.state',
      'custom.home.renew',
      'custom.home.set',
      'custom.home.set',
    ])
    // It is only sent when the switch is pressed, when an older one answers, or by the app itself
    // where the switch was left on and none runs, as after a restart of the console. That last
    // one never where it was not left on, never while starting games from this app is off, and
    // never in a safe start, in which an older one is not replaced either.
    const again = app.get('src/lib/home.ts')?.match(/^async function asLeft\([\s\S]*?\n\}$/m)?.[0]
    expect(again).toMatch(
      /if \(saved\.homeMode !== 'stay'\) return\n {2}if \(await heldAtStart\(\)\) return\n[\s\S]*if \(!saved\.launching\) \{[\s\S]*?\n {4}return\n {2}\}\n {2}try \{\n\s*await native\.custom\.home\.set\(\{ mode: 'stay', ownTitleId \}\)/,
    )
    expect(again?.match(/custom\.home\.\w+/g)).toEqual(['custom.home.set'])
    const older = app.get('src/lib/home.ts')?.match(/^async function renew\([\s\S]*?\n\}$/m)?.[0]
    expect(older).toMatch(/\{\n {2}if \(await heldAtStart\(\)\) return\n[\s\S]*custom\.home\.renew/)
    // And a saved “off” is never written over by what runs.
    expect(again).toMatch(/if \(runs === 'stay' && saved\.homeMode === undefined\) await update/)
    expect(again?.match(/update\(/g)).toHaveLength(1)
    const renew = rust.get(home)?.match(/^fn renew\([\s\S]*?\n\}$/m)?.[0]
    expect(renew).toMatch(
      /mode == Mode::Off \{\s*return Ok\(false\)[\s\S]*runs >= VERSION \{\s*return Ok\(false\)/,
    )
    expect(rust.get(home)?.match(/write_all\(PROGRAM\)/g)).toHaveLength(1)
  })

  it('is not taken further by the two programs that run outside the app', () => {
    const c = sources('native/shelf/launcher', /launcher\/\w+\.c$/)
    expect([...c.keys()].sort()).toEqual(
      ['home.c', 'launch.c'].map((name) => `native/shelf/launcher/${name}`),
    )
    const code = [...c.values()].join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
    // Of the console they ask what is open, what is in front and whether it stays on. They start an
    // app, or bring one forward: for that one library of the home screen is loaded into home.c.
    expect([...new Set(code.match(/\bsce\w+/g))].sort()).toEqual([
      'sceKernelLoadStartModule',
      'sceKernelOpenEventFlag',
      'sceKernelPollEventFlag',
      'sceKernelSendNotificationRequest',
      'sceLncUtilGetAppId',
      'sceLncUtilGetAppIdOfRunningBigApp',
      'sceLncUtilGetAppTitleId',
      'sceLncUtilInitialize',
      'sceLncUtilLaunchApp',
      'sceLncUtilSetAppFocus',
      'sceShellUIUtilInitialize',
      'sceShellUIUtilLaunchByUri',
      'sceSystemServiceLaunchApp',
      'sceUserServiceGetForegroundUser',
      'sceUserServiceInitialize',
    ])
    expect([...new Set(code.match(/"\/[^"]*"/g))].sort()).toEqual([
      '"/data/ps5-theme"',
      '"/dev/null"',
      '"/home.log"',
      '"/home.new"',
      '"/home.old.log"',
      '"/home.txt"',
      '"/launch.log"',
      '"/mnt/ext0/user"',
      '"/mnt/ext1/user"',
      '"/mnt/sandbox"',
      '"/mnt/sandbox/%s"',
      '"/system_ex/common_ex/lib/libSceShellUIUtil.sprx"',
      '"/user"',
      '"/user/app/%s/%s"',
    ])
    expect(code.match(/\b(mkdir|open|rename)\s*\([^)]*\)/g)).toEqual([
      'mkdir(FOLDER, 0755)',
      'open(FOLDER "/home.new", O_WRONLY | O_CREAT | O_TRUNC, 0644)',
      'rename(FOLDER "/home.new", FOLDER "/home.txt")',
      'open(FOLDER "/home.txt", O_RDONLY)',
      'rename(FOLDER "/home.log", FOLDER "/home.old.log")',
      'mkdir(FOLDER, 0755)',
      'open(FOLDER "/home.log", O_WRONLY | O_CREAT | (anew ? O_TRUNC : O_APPEND)',
      'open("/dev/null", O_RDWR)',
      'open(FOLDER "/launch.log", O_WRONLY | O_CREAT | (anew ? O_TRUNC : O_APPEND)',
    ])
    expect(code).not.toMatch(
      /\b(unlink|remove|rmdir|f(re)?open|(open|rename|unlink|mkdir|(sym)?link|mknod|mkfifo|f?chmod|f?chown)at|mkd?s?temp\w*|creat|f?truncate|(sym)?link|mkfifo|mknod|f?chmod|f?chown|n?mount|unmount|kill(pg)?|ptrace|syscall|ioctl|exec\w*|\w*spawn\w*|[rv]?fork|system|popen|dlopen|dlsym|mmap|mprotect|sysctlbyname|jailbreak\w*|kernel_(?!dynlib_dlsym)\w+)\s*\(/,
    )
    // Where the two functions of that library are is all that the kernel is asked. The payload SDK
    // finds every other function of the list above in the same way.
    expect(code.match(/\bkernel_\w+\((?!pid_t)[^)]*\)[^;]*/g)).toEqual([
      'kernel_dynlib_dlsym(-1, (uint32_t)library, "sceShellUIUtilInitialize")',
      'kernel_dynlib_dlsym(-1, (uint32_t)library, "sceShellUIUtilLaunchByUri")',
    ])
    expect(code.match(/\bsceKernelLoadStartModule\((?!const)/g)).toHaveLength(1)
    expect(code.match(/"\w+:[^"]*"/g), 'the one link').toEqual(['"psgm:play?id=%s"'])
    expect(code).not.toMatch(/INADDR_(?!LOOPBACK)|inet_|gethost|getaddrinfo/)
    // Of the programs that run they only ask for the list, and of an installed game only whether
    // its files are there.
    expect(code.match(/\bsysctl\((?!const)[^)]*\)/g)).toEqual([
      'sysctl(all, 4, 0, &size, 0, 0)',
      'sysctl(all, 4, list, &size, 0, 0)',
    ])
    expect(code.match(/\bl?stat\([^)]*\)/g)).toEqual([
      'stat(FOLDER "/home.log", &log)',
      'stat(FOLDER "/launch.log", &log)',
      'lstat(path, &file)',
      'lstat(path, &file)',
    ])
    // Every way in which an app is started, each once.
    const plain = (name: string) =>
      (c.get(`native/shelf/launcher/${name}`) ?? '').replace(/\/\*[\s\S]*?\*\//g, '')
    const starts = plain('launch.c')
    const asks = /\bsce\w*Launch(?!ByUri)\w*\s*\((?!const)[^)]*\)/g
    expect(starts.match(asks)).toEqual([
      'sceSystemServiceLaunchApp(title, (char **)',
      'sceLncUtilLaunchApp(title, argv, param)',
      'sceSystemServiceLaunchApp(title, (char **)',
      'sceLncUtilLaunchApp(game, argv, param)',
    ])
    expect(starts.match(/(?<!static outcome )\bstart\s*\((?:[^()]|\([^()]*\))*\)/g)).toEqual([
      'start(game, shelf, &param, said, quick, had)',
      'start(shelf, shelf, &param, back, 0, has_sandbox(shelf) == 1)',
    ])
    // A game that came and has ended is only said so: the shelf is started after a refusal alone,
    // as home.c brings it back after a game, and two that ask would ask twice.
    expect(starts).toMatch(/if \(end == ENDED\) return ended\(game, shelf\);/)
    expect(starts.match(/static int ended\([^{]*\{[\s\S]*?\n\}/)?.[0]).not.toMatch(
      /start\s*\(|Launch/,
    )
    expect(plain('home.c').match(asks)).toEqual(['sceLncUtilLaunchApp(shelf, argv, &param)'])
    // And home.c asks for the shelf from one place only.
    expect(plain('home.c').match(/(?<!static int )\bopen_shelf\s*\([^)]*\)/g)).toEqual([
      'open_shelf(enough == CALM ? 0 : first ? 1 : BUSY_ASKS, &before, first, works)',
    ])
    // A game is asked for in front of the shelf in one place only, once, and when it is installed.
    expect(starts.match(/(?<!int )\bask_for\(/g)).toHaveLength(1)
    expect(starts).toMatch(
      /int asked = quick && installed && front && !is_running\(game\) &&\s+ask_for\(game, shelf, &param\);/,
    )
    // Whether it still is in front is looked at right before that.
    expect(starts).toMatch(
      /if \(hung_up\(\) \|\| sceLncUtilGetAppId\(shelf\) != shelf_app \|\|\s+sceLncUtilGetAppIdOfRunningBigApp\(\) != shelf_app\) \{[^{}]*return 0;\s+\}\s+int said = sceLncUtilLaunchApp\(game, argv, param\);/,
    )
    // Starting an app closes a paused game. So the return after the PS button only asks for the shelf
    // while that runs and nothing else is open, and has no other way.
    const home = c.get('native/shelf/launcher/home.c') ?? ''
    const body = (name: string) =>
      home.match(
        new RegExp(`^static [^\\n;]*\\b${name}\\([^\\n;]*\\) \\{(?:[^\\n]*\\}|.*?\\n\\})$`, 'ms'),
      )?.[0]
    const parts = ['after_the_ps_button', 'why_not', 'ask_for_it', 'stay_there', 'note', 'watch']
    const back = parts.map((name) => {
      expect(body(name), name).toBeDefined()
      return body(name)
    })
    expect(
      back.join('\n').match(/\b(sce(?!\w*Get)\w+|\w*[lL]aunch\w*|open_shelf|in_front|is_up)\(/g),
    ).toEqual(['sceKernelLoadStartModule('])
    expect(home.match(/(?<!int )\bask_for_it\(/g)).toHaveLength(1)
    expect(home).toContain('int refused = why ? 0 : ask_for_it();')
  })

  it('is taken for sounds too, which only reads two kinds of file', () => {
    const files = 'native/shelf/src/console_files.rs'
    expect(having(rust, /TcpStream|UdpSocket|std::net/)).toEqual([
      'native/shelf/src/address.rs',
      files,
      'native/shelf/src/home.rs',
      'native/shelf/src/launcher.rs',
    ])
    expect(having(rust, /console_files::/)).toEqual(['native/shelf/src/sound.rs'])
    const text = rust.get(files) ?? ''
    expect(text.match(/"(GET|POST|PUT|DELETE) [^{ ]*/g)).toEqual(['"GET /fs'])
    expect(text.match(/\d{4,5}(?=;)/g), 'websrv and the length of a line').toEqual(['8080', '4096'])
    expect(text.match(/"[^"]*(?:\/user|\/system|\/data|\/mnt|\.at9|\.rco)[^"]*"/g)).toEqual([
      '"/system_ex/vsh_asset/Sce.PlayStation.PUI_UI3.rco"',
      '"/user/appmeta/{title}/snd0.at9"',
      '"/user/appmeta/external/{title}/snd0.at9"',
      '"/user/app/{title}/sce_sys/snd0.at9"',
    ])
    expect(text.match(/"\/[^"]*"/g), 'and no other path').toHaveLength(4)
    expect(text, 'only this console').not.toMatch(/Ipv4Addr::(?!LOCALHOST)\w+/)
    expect(text, 'or one at home, in the preview').toContain(
      '(ip.is_loopback() || ip.is_private()).then_some(ip)',
    )
    const player = rust.get('native/shelf/src/sound.rs') ?? ''
    expect(player, 'all of it is looked at').toContain('fn read_music')
    expect(player.match(/File::\w+\([^)]*\)/g)).toEqual([
      'File::open(self.port, SOUNDS, &go_on)',
      'File::open(self.port, path, go_on)',
    ])
    expect(player.match(/Player::open\([^)]*\)/g)).toEqual(['Player::open(mixer, WEBSRV)'])
    expect(having(app, /custom\.sound/)).toEqual(['src/lib/sounds.ts'])
  })

  it('is taken to learn the address of the console, which sends nothing', () => {
    const text = rust.get('native/shelf/src/address.rs') ?? ''
    expect(text.match(/libc::\w+(?=\()/g)?.sort()).toEqual([
      'libc::connect',
      'libc::getsockname',
      'libc::socket',
    ])
    expect(text).toContain('libc::socket(libc::AF_INET, libc::SOCK_DGRAM, 0)')
    expect(text).not.toMatch(/SOCK_STREAM|TcpStream|UdpSocket|send\w*\(|write\w*\(/)
    expect(having(app, /shelf\.address\(/)).toEqual(['src/server/gate.ts'])
  })

  it('is not open to native code either', () => {
    expect(rust.size).toBeGreaterThan(5)
    expect(having(rust, /std::(fs|process)|fs\s*\.\s*(write|remove|rename|mkdir)/)).toEqual([])
  })

  it('is not taken by what native code asks the system itself: for memory and a connection', () => {
    const asks = [...rust.values()].flatMap((text) => text.match(/libc::\w+(?=\()/g) ?? [])
    expect([...new Set(asks)].sort()).toEqual([
      'libc::connect',
      'libc::getsockname',
      'libc::mmap',
      'libc::munmap',
      'libc::socket',
    ])
    expect(having(rust, /use libc|extern crate/)).toEqual([])
    expect(having(rust, /extern "C"/), 'and who is signed in').toEqual(['native/shelf/src/user.rs'])
  })
})

describe('read-only folder listings', () => {
  const url = 'http://127.0.0.1:10101/api/v1/files'
  const body = JSON.stringify({ path: '/data/homebrew', include_files: true, offset: 0 })
  it('allows the exact local listing and the same request via the console address', async () => {
    settings = '{}'
    own = '192.168.0.5'
    await http.request({ url, method: 'POST', body })
    await http.request({ url: url.replace('127.0.0.1', own), method: 'POST', body })
    expect(done).toHaveBeenCalledTimes(2)
  })
  it('rejects mutations, other hosts, malformed listing requests and traversal', async () => {
    for (const bad of [
      undefined,
      '{}',
      body.replace('true', 'false'),
      body.replace(':0', ':-1'),
      body.replace('}', ',"action":"delete"}'),
      body.replace('}', ',"offset":0}'),
      ...[
        'relative',
        '/a/../b',
        '/a/%2e%2e/b',
        '/a/%252e%252e',
        '/a//b',
        '/a/./b',
        '/a/\\..',
        '/a/\u0000',
      ].map((path) => JSON.stringify({ path, include_files: true, offset: 0 })),
    ]) {
      await expect(http.request({ url, method: 'POST', body: bad })).rejects.toThrow('gate')
    }
    for (const other of [
      `${url}/delete`,
      `${url}?action=move`,
      url.replace('127.0.0.1', '192.168.0.8'),
    ]) {
      await expect(http.request({ url: other, method: 'POST', body })).rejects.toThrow('gate')
    }
    await expect(http.request({ url })).rejects.toThrow('gate')
    expect(done).not.toHaveBeenCalled()
  })
})
