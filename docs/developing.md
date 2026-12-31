# Developing Kura Launcher

Built with [ProsperoKit](https://github.com/AdamGoodApp/prosperokit): React 19 and TanStack, Tailwind class names, a Rust
engine, and a software renderer for the cases.

The rules the project was built under, what has been seen on a real console and what is left open are in the
[maintainer notes](maintainer-notes.md).

```sh
pnpm dev                         # desktop window with live reload
pnpm preview                     # production build in the desktop window
pnpm build:ps5                   # dist/ps5/<TITLE_ID>/ and dist/ps5/<TITLE_ID>.zip (needs Docker)
pnpm deploy <ip>                 # builds it, then uploads it by FTP
pnpm lint && pnpm typecheck
pnpm test && pnpm test:native    # TypeScript, Rust, and the helper on a pretend console
pnpm art                         # optional: bundles artwork for games.json (SGDB_KEY, TGDB_KEY, custom/)
node scripts/box-scans.mjs       # optional: renews the list of box scans (titles and paths only)
node scripts/archive-names.mjs   # optional: renews the names that libretro uses for boxes and logos
```

- In the desktop window games cannot be started, `samples.json` is shown while `games.json` is empty, every listed game
  counts as installed, artwork requires the same opt-in as on console, and play times and trophies are made up.
- `pnpm exec prosperokit dev --ps5 <ip>` replaces the app on the console with one that needs your computer. `pnpm deploy <ip>`
  puts the normal one back.
- `dev`, `preview` and `build:host` go through `scripts/host.mjs`, because ProsperoKit 0.1.0-alpha.3 leaves native modules
  out of the desktop host.
- Set your own `titleId` in `prosperokit.config.ts` before you share a build: two apps with the same one overwrite each other.
- Server functions run on the console and are no trust boundary. Never put secrets in the code.

| Path                        | What                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/routes/`               | the shelf, search, profile, Settings and Customise tabs                                                        |
| `src/components/shelf/`     | tabs, the game's name and buttons, the panels, the flat shelf                                                  |
| `src/lib/systems.ts`        | every console: box size, colours, label. Add new ones here                                                     |
| `src/lib/system-logos.ts`   | where each console's logo is looked up; the pictures are not in this repository                                |
| `src/lib/descriptions.json` | the descriptions that come with the app                                                                        |
| `src/lib/games.ts`          | what is on the shelf: installed games, `games.json`, and your changes                                          |
| `src/lib/safe-start.ts`     | what notices that the last start went wrong                                                                    |
| `src/server/`               | installed games, artwork and saved settings; runs on the console                                               |
| `src/server/gate.ts`        | the only way to files and the network, with the list of what is allowed. A test fails when code goes around it |
| `src/server/box-scans.json` | where the box scans are; the pictures are not in this repository                                               |
| `native/shelf/render/`      | draws each case in 3D; `cargo run --release --example shots` to look                                           |
| `native/shelf/sound/`       | reads the console's sound files                                                                                |
| `native/shelf/src/`         | the render thread, sounds, and starting games                                                                  |
| `native/shelf/launcher/`    | starts a game; `home.c` is behind _Use as home screen_. `build.sh` rebuilds both, `--check` compares them      |
| `prosperokit.config.ts`     | app name, title ID, icon, FTP port                                                                             |

Four things do not go through `gate.ts`: starting a game (`native/shelf/src/launcher.rs`), the switch _Use as home screen_
(`native/shelf/src/home.rs`), reading the console's sounds (`native/shelf/src/console_files.rs`), and the small
pictures to choose a cover from, which the engine fetches itself. There are none of those while online look-ups are off.

## Build it and put it on your console

You need [Node.js](https://nodejs.org) 22.18 or newer, [pnpm](https://pnpm.io), and [Docker](https://www.docker.com), which
must be running. The desktop preview also needs [Rust](https://rustup.rs).

```sh
git clone https://github.com/reinkaoss/Kura-Launcher.git
cd Kura-Launcher
pnpm install
pnpm deploy <ip>   # the IP address of your console, with the app closed
```

The last line builds the app and copies it to the console. To check your setup first, run
`pnpm exec prosperokit doctor --ps5 <ip>`. To take the app off again: `pnpm exec prosperokit undeploy <ip>`.

## The desktop preview

- **Keys:** arrows to move, Enter = ✕, Esc = ○, Space = □, Tab = △, Q / E = L1 / R1, Z / C = L2 / R2, F1 = Options,
  F2 = touchpad. A controller connected to your computer works too.
- **Sounds:** it is silent, unless you give it the address of a console on your own network on which websrv is running:
  `SHELF_CONSOLE=<ip> pnpm preview`. The music of games plays on the console only.
- **Games you own but have not installed:** list them in `games.json`, by console, before you build. Settings can then show or
  hide them. Give a game an `"about"` to write its description yourself. The list is empty at first; `samples.json` shows how
  it is written.
