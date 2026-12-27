# My Console Ui

Your games as 3D cases on a shelf, over the wide picture of the one in focus. A PS5 homebrew app
built with [ProsperoKit](https://github.com/AdamGoodApp/prosperokit): React 19 + TanStack, Tailwind
class names, a Rust engine, and a software renderer for the cases (`native/shelf`).

## On the console

| Button       | What it does                       |
| ------------ | ---------------------------------- |
| ✕            | Start the game in focus            |
| Options      | Play, console, rename, cover, hide |
| Left / right | Previous or next game              |
| Up           | The Play and ··· buttons           |
| Down or L2   | Details of the game                |
| L1 / R1      | Previous or next tab               |
| R2           | Cinema: only the picture           |
| □            | Another view of the tab            |
| △            | Customise tabs                     |
| Touchpad     | Sort and filter                    |

The game in focus is shown at the upper right the way the console's home screen shows it: its logo
when one is found (its name otherwise), a line about it, then _Play Game_ and _···_ (the same as ✕
and Options).

**A game under the wrong system**, for example an N64 game installed as a package and listed as
PS5: press Options, choose Console, and pick the right one. It moves to that system's tab, in that
system's box, and still starts with ✕. With online look-ups on, most of Nintendo's own games are
recognised without that: a package is moved when Nintendo sells a game of exactly that name which is
neither on Steam nor known as a PS4 or PS5 box. Of a game with a Switch remake and an older original,
the remake is chosen. What you choose under Options always wins. _Undo my changes_ puts back what was detected.

**What must be running** on the console:
- To list installed games: [ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus) 1.7 or
  newer (port 10101). Without it the shelf shows the list from last time, and `games.json`.
- To start games: a payload loader (port 9021), or websrv (port 8080).

**Artwork** and what is told about a game are looked up online only when you switch that on: Settings → _Look for artwork online_,
off on a console until then (the desktop preview always looks). While it is off nothing on the
internet is asked for anything, and artwork found before stays. While it is on, each game is looked
up once and what is found is kept on the console. Covers: scans of
the printed boxes (PS5, PS4, Switch and Switch 2), then libretro's box scans, then Steam (not for older systems, where it may be a remake), then the
PlayStation Store or Nintendo's site. A digital cover found earlier is replaced when there is a scan
of the box; one you chose yourself never is. Logos of older games: libretro. Wide pictures and logos: SteamGridDB when there is a
key in Settings, then the PlayStation Store or Nintendo's site (wide pictures only), then Steam, and
for logos Wikimedia Commons last. The logos of the consoles, on the cases and beside the titles, are
looked up on Wikimedia Commons too; until one is there, the console's short name stands in its place.
No picture of a game or a logo comes with the app. A
game without a wide picture gets a background made from its cover; one without a cover gets a
printed title. One look-up aims to take ten seconds at most; a very slow connection can stretch it. Game titles are sent to those sites to search for them. A site that
cannot be reached is left alone until the app is started again, and what it might have had is asked
for then. On the console PlayStation's own sites are never asked; only the desktop preview does that.

**Starting up** needs nothing but the app's own files: the shelf opens with the games from last time,
and the console is asked what is installed after that. If the saved settings cannot be read within
three seconds, the shelf opens flat, because 3D may have been switched off for a reason.

**Play time, last played and trophies** come from the console's own files through websrv. PS5 games
only for trophies. In the desktop window the figures are made up.

**Descriptions** come with the app, in `src/lib/descriptions.json`: a line and a longer text for well
known games, found by title, installed or not. For any other game a short text is looked up:
Nintendo's site for Nintendo's systems, then Steam, then Wikipedia (which is named under it). To write your own, give a game in `games.json` an
`"about"`. A game nobody has written about shows none.

**Media** is the tab for what is not a game. Anything installed whose title ID is not a retail
game's (`PPSA…`, `CUSA…` and the like) goes there as a square tile with its own icon: homebrew,
media apps. Options → Console moves a title in or out of it.

**Tabs** can be renamed, moved and hidden in Settings → _Customise tabs_. Each has its own view:
Shelf, Gallery (seven covers a row), Compact (ten covers a row) or List.

**Sort and filter** is the button at the top left of every tab with more than one game. The d-pad
goes there, and the touchpad opens it from anywhere on the tab. It sorts the tab, and shows only the
games of one console or with one status. A filter lasts until the app is closed.

**If something goes wrong.** This is an ordinary app: the PS button leaves it and closing it leaves
the console as it was. The 3D cases are drawn by native code, so three things guard them. Settings →
_3D cases_ switches them off: the shelf is then drawn flat by the interface, and no native code draws
or reads a picture. If the app closed while starting them, the next start switches them off by
itself and says so. If the shelf stops drawing for three seconds, the flat shelf takes over until the app is
started again. Settings → _Start games from this app_ switches off the one thing that reaches
outside the app: the helper sent to your payload loader when you press ✕.

**What it may touch.** The app writes to its own folder only. It asks ShadowMountPlus for the list of
games and reads files through websrv, and changes nothing there. It never talks to PlayStation's servers. `src/server/gate.ts` refuses
anything else, and its test fails when code goes around it.

`games.json` lists the games you own that are not installed. Settings can hide them.

## Commands

```sh
pnpm install
pnpm dev                       # desktop window with live reload
pnpm prosperokit dev --ps5 <ip>  # the same on the console
pnpm build:ps5                 # dist/ps5/<TITLE_ID>/ and dist/ps5/<TITLE_ID>.zip (needs Docker)
pnpm deploy                    # FTP upload to /data/homebrew/<TITLE_ID> (pass the console IP or set ps5.host)
pnpm preview                   # production build in the desktop host
pnpm art                       # optional: bundles artwork for games.json (SGDB_KEY, TGDB_KEY, custom/)
node scripts/box-scans.mjs     # optional: renews the list of box scans (titles and paths only)
node scripts/archive-names.mjs # optional: renews the names that libretro uses for boxes and logos
pnpm test && pnpm test:native  # TypeScript and Rust tests
pnpm lint && pnpm typecheck
```

In the desktop window: arrows, Enter = ✕, Esc = ○, Space = □, Tab = △, Q / E = L1 / R1,
F1 = Options, F2 = touchpad. A controller plugged into the computer works too. Games cannot be
started there, and the window has no console to ask, so every listed game counts as installed.

`pnpm dev`, `preview` and `build:host` go through `scripts/host.mjs`, because ProsperoKit
0.1.0-alpha.3 leaves native modules out of the desktop host.

## Layout

| Path                        | What                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `src/routes/`               | the shelf, search, profile, Settings and Customise tabs                                      |
| `src/components/shelf/`     | tabs, the game's name and buttons, the Options panel, the flat shelf                         |
| `src/lib/systems.ts`        | every system: box size, colours, label. Add new ones here                                    |
| `src/lib/system-logos.ts`   | where each console's logo is looked up; the pictures are not in this repository              |
| `src/lib/games.ts`          | what is on the shelf: installed games, `games.json`, and your changes                        |
| `src/server/`               | installed games, artwork and saved settings; runs on the console                             |
| `src/server/gate.ts`        | the only way to files and the network, with the list of what is allowed                      |
| `src/server/box-scans.json` | where the box scans are; the pictures are not in this repository, as their terms are unknown |
| `native/shelf/render/`      | draws each case once in 3D; `cargo run --release --example shots` to look                    |
| `native/shelf/src/`         | the render thread, the threads that draw cases, and starting games                           |
| `native/shelf/launcher/`    | the small payload that starts a game; `build.sh` rebuilds it                                 |
| `prosperokit.config.ts`     | app name, title ID, icon, PS5 host                                                           |

Set a unique `titleId` in `prosperokit.config.ts` before sharing builds: two titles with the same
ID overwrite each other on the console.

## Security note

Server bundles ship on the console, and server functions are not a trust boundary on-device. Never
inline secrets; `prosperokit build` fails when it finds secret-looking values.

## License

This app is a derivative of ProsperoKit and the PS5 native app kit, so it is licensed
**GPL-3.0-or-later**; see `LICENSE`. Third-party notices are in the ProsperoKit docs
(`docs/licensing.md`).
