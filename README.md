# Kura Launcher

<img src="branding/logo.webp" width="320" alt="The logo of Kura Launcher">

Your games as 3D cases: one big case in the middle, a whole shelf with every spine to the front, or one case with its
disc half way out. A homebrew app for a jailbroken PS5: it looks like a theme, opens like any other app, and changes
nothing about your console.

_Kura_ (蔵) is Japanese for the storehouse in which a family kept what it valued.

[![Support me on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/reinkaoss)

![Showcase: the selected game as a big 3D case in the middle, with its title, play time and the Play button below](docs/screenshots/showcase.jpg)

![Bookshelf: every game side by side with its spine to the front, and the selected one pulled out](docs/screenshots/bookshelf.jpg)

![Disc: one case with its disc half way out, over the picture of the game, and all covers in a row below](docs/screenshots/disc.jpg)

> [!WARNING]
> **Use this at your own risk.** I am not responsible for anything that happens to your console, your
> games, your saves or your account. See the [disclaimer](#disclaimer).

> [!NOTE]
> This is an early version. On one real PS5 (firmware 13.60) covers, backgrounds, music and starting a game work.
> The **new 3D views** (Showcase, Bookshelf and Disc, with the moving light), **rest mode**, _Show files_ and _Open by itself_
> have not been tested on a console yet. Please read
> [the first time on your console](#the-first-time-on-your-console) before you start.

<sub>The games in these pictures are made up. Yours show their own covers, backgrounds and logos.</sub>

**Contents:** [No piracy](#no-piracy) · [What it does](#what-it-does) · [What you need](#what-you-need) · [Install](#install) ·
[Controls](#controls) · [Using it](#using-it) · [Is it safe?](#is-it-safe) ·
[Turn it off or remove it](#turn-it-off-or-remove-it) · [Troubleshooting](#troubleshooting) ·
[For developers](#for-developers) · [Support](#support) · [Disclaimer](#disclaimer) · [Licence](#licence)

## No piracy

**This project has nothing to do with piracy.** It is a different look for the games that are already on your console.
- It contains no games, and it does not list, link to, download or install any.
- It does not remove or get around copy protection, and it contains no jailbreak.
- It is meant for homebrew and for your own backups of games that you own.
- When artwork look-ups are on, it asks for pictures and descriptions only, never for games.

Please do not ask here where to get games: such issues will be closed. Versions of this app that were changed to offer or
download games are not mine, and I do not support them.

## What it does

- **3D cases** in the shape of each console's real box, from the NES to the PS5, or a flat shelf if you prefer.
- **Starts your games** with ✕. This app closes, the console's own home screen shows for a moment, and the game opens.
- **Puts games under the right console.** An N64 game installed as a package is listed as a PS4 or PS5 game.
  Move it to N64 and it gets an N64 box on the N64 tab.
- **Finds covers, backgrounds, logos and descriptions** by itself, if you let it go online.
- **Shows play time, last played and trophies** of the selected game.
- **Seven views:** Showcase, Bookshelf, Disc, Gallery, Compact, List and Orbit, chosen for each tab.
  In Disc, only consoles with loose discs have one: not cards or cartridges, nor the UMDs of the PSP.
- **Your own order:** rename, move and hide tabs, make collections, sort, filter, pin, rate, and mark games as
  playing, completed or abandoned.
- **Media tab** for homebrew and media apps.
- **Cinema mode** that leaves only the artwork.

|                                                                                                                 |                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The page of a game, with its story, play time and trophies](docs/screenshots/details.jpg)<br>**Game details** | ![Choosing Nintendo 64 for a game that was detected as PS4: the case is now an N64 box](docs/screenshots/console.jpg)<br>**Pick the right console** |
| ![Covers in rows of seven](docs/screenshots/gallery.jpg)<br>**Gallery view**                                    | ![Games in a list, with the selected cover beside it](docs/screenshots/list.jpg)<br>**List view**                                                   |
| ![The list of views, with the one in focus shown beside it](docs/screenshots/view.jpg)<br>**Choose a view**     | ![The page to rename, move and hide tabs](docs/screenshots/tabs.jpg)<br>**Customise tabs**                                                          |
| ![The settings page](docs/screenshots/settings.jpg)<br>**Settings**                                             | ![Only the artwork and the clock](docs/screenshots/cinema.jpg)<br>**Cinema**                                                                        |

## What you need

**On the console**, already jailbroken:

| For                    | You need                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Installing this app    | An FTP server (port 2121), and [ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus), which puts it on the home screen |
| Listing your games     | ShadowMountPlus **1.7 or newer** (port 10101)                                                                                  |
| Stock backgrounds      | websrv (port 8080), or Kraken Mount (port 8097) for PS5 games                                                                  |
| Starting games         | A payload loader (port 9021), or websrv (port 8080)                                                                            |
| Play time and trophies | websrv (port 8080)                                                                                                             |
| Sounds and game music  | websrv (port 8080), best 0.35 or newer                                                                                         |

Starting games through the payload loader works on firmware **up to 13.60**. On newer firmware the app says that
the game did not start, and you can still start it from the home screen.

**On your computer**, to build it: [Node.js](https://nodejs.org) 22.18 or newer, [pnpm](https://pnpm.io), and
[Docker](https://www.docker.com), which must be running. The desktop preview also needs [Rust](https://rustup.rs).

## Install

1. Get the code:

   ```sh
   git clone https://github.com/reinkaoss/Kura-Launcher.git
   cd Kura-Launcher
   pnpm install
   ```

2. If this app is open on the console, close it. Then build and upload it, with the IP address of your console:

   ```sh
   pnpm deploy 192.168.1.50
   ```

   This copies the app to `/data/homebrew/PPSA91671`. If the upload is interrupted, run it again before you
   open the app.

3. Wait for ShadowMountPlus to add the tile, called **Kura Launcher**, to the home screen.

> [!NOTE]
> **Did you have it as _My Console Ui_?** It is the same app: upload the new one over it, and what you saved stays. Your
> console goes on showing the old name and icon, because ShadowMountPlus adds an app only once. To see the new ones,
> [remove it](#turn-it-off-or-remove-it), but leave out the last step, and install it again. The console may delete your
> settings and covers along with the tile all the same.

To check your setup first, run `pnpm exec prosperokit doctor --ps5 192.168.1.50`.

### The first time on your console

Try one new thing at a time:
1. **Hold L2 while the app opens.** It starts with a flat shelf and no sound, without any of its own 3D or sound code.
2. Leave _Look for artwork online_ off for now.
3. When your games are listed, press ✕ on one and see that it starts.
4. Open the app again and switch on _3D cases_ in Settings.
5. Then _Sounds_, first _Effects only_.
6. Switch on _Look for artwork online_ if you want covers to be found.
7. Only then [_Open by itself_](#open-it-by-itself-like-a-home-screen): first the switch alone with one game, then a rest,
   and the autoload list last.

## Controls

| Button       | What it does                                                         |
| ------------ | -------------------------------------------------------------------- |
| ✕            | Start the selected game                                              |
| Options      | Play, details, files, collections, console, rename, cover, pin, hide |
| Left / Right | Previous or next game                                                |
| L1 / R1      | Previous or next tab                                                 |
| L2           | Game details                                                         |
| R2           | Cinema: only the artwork                                             |
| □            | Choose a view, for this tab or for every tab                         |
| △            | Customise tabs                                                       |
| Touchpad     | Sort and filter                                                      |
| ○            | The menu at the bottom, and back                                     |

**□** opens the list of views, and each one is shown beside it as you move to it. ✕ keeps it for this tab, △ for every
tab, and ○ goes back to the one you had.

In **Showcase**, **Bookshelf** and **Disc**, Down opens the details. Hold Left or Right to go faster. In **Orbit**, Left and Right loop through the games, Up and Down switch tabs, and L2 opens details. In the **other views**, Up and
Down move between the rows, and Down from the last row leads to the menu.

**Show files** in Options opens a read-only listing at the location reported
by ShadowMountPlus. For images and packages, the file is selected in its folder. Press ✕ for folder
navigation or file information and ○ to go up or close. Installed games may need websrv running.
No file contents are opened. Titles without a reported location show a message.

**In the desktop preview:** arrows to move, Enter = ✕, Esc = ○, Space = □, Tab = △, Q / E = L1 / R1,
Z / C = L2 / R2, F1 = Options, F2 = touchpad. A controller connected to your computer works too.

## Using it

### A game under the wrong console

Press **Options → Console** and pick the right one. The game moves to that console's tab, gets that console's box,
and still starts with ✕. _Undo my changes_ puts back what was detected.

With online look-ups on, most of Nintendo's own games are recognised without that. If a game has a Switch remake
and an older original, the remake is chosen. What you choose yourself always wins.

### Covers, backgrounds and logos

The background of an installed game is the one that your console's own home screen has, if websrv or Kraken Mount can
hand it out. It is read once and kept in this app's folder.

On a console nothing else is looked up until you switch on **Settings → Look for artwork online**. Then each game is
looked up once, and what is found is kept on the console. Until then a game shows the icon from its tile, or a case
with its title printed on it.
- **Covers:** scans of printed boxes first, then libretro, Steam and Nintendo's site.
- **Backgrounds and logos:** SteamGridDB if you enter your own free key in Settings, then Nintendo's site, Steam,
  libretro and Wikimedia Commons.
- **Descriptions:** a set that comes with the app, then Nintendo's site, Steam and Wikipedia.

To choose a cover yourself, press **Options → Cover**. A cover that you chose is never replaced.

Game titles are sent to those sites to search for them. PlayStation's own sites are never contacted from a console.

### Tabs, collections and views

- **△** opens _Customise tabs_: rename, move and hide tabs, change the view of each one, or make a collection.
- **Options → Collections** adds the selected game to one.
- **Sort and filter**, on the touchpad, sorts a tab by title, console, last played or your rating, and shows only one
  console or status. A filter lasts until you close the app.
- **Settings → Appearance** has four presets (Classic, Minimal, Collector, Cinematic), what is behind the cases (moving
  light, still light, or the picture of the game), the game's logo in the place of its title (Disc always has the
  picture and the logo), the size of the 3D cases, the space between the covers in Gallery and Compact, and when Cinema
  starts by itself.

**Media** holds what is not a game: anything whose title ID is not that of a retail game. _Options → Console_ moves a
title in or out of it.

### The menu at the bottom

![Home, Continue playing, Search, Messages, Cinema, Customise tabs, online artwork, controller light, Settings, profile, and close](docs/screenshots/row.jpg)

Press ○. From left to right: Home, Continue playing, Search, Messages (the last three things the app told you), Cinema,
Customise tabs, online artwork, controller light, Settings, profile, and close this app. A red dot at _Menu_ means that
there is a new message. The PS button still opens the console's own Control Centre.

### Games you own but have not installed

List them in `games.json`, by console, before you build. Settings can then show or hide them. Give a game an `"about"` to
write its description yourself. The list is empty at first; `samples.json` shows how it is written.

### Sounds and music

Moving, selecting and going back sound as they do on your console, and a game that has music on the home screen plays it
here too, a moment after you select it. Both are read from your own console through websrv each time the app opens. They
are kept in memory only, and none of them are in this repository. Without websrv the app is silent. _Sounds_ in Settings
switches either of them off, or both.

Music longer than a minute starts again after that. When you go to the home screen it fades, and it comes back with the
first button you press here again.

The desktop preview is silent too, unless you give it the address of a console on your own network on which websrv is
running: `SHELF_CONSOLE=192.168.1.50 pnpm preview`. Then you hear that console's interface sounds. The music of games plays
on the console only.

### Open it by itself, like a home screen

Optional, and off until you switch it on. The app then opens after the jailbreak, and comes back when you close a game. The
console's own home screen stays as it is: this app only opens in front of it, two or three seconds after a game and about
ten seconds after the jailbreak.
1. Press _Open by itself, like a home screen_ in Settings until it says what you want. That starts a small program, which
   works until you restart the console.
   - **After a game:** also after the jailbreak.
   - **After a game or the PS button:** also when you hold the PS button in this app to go to the home screen. This is
     new and not tested on a console yet, see [below](#back-after-the-ps-button).
   - **Off:** this app opens only when you open it.
2. To have it after every jailbreak too, add [`home.elf`](native/shelf/launcher/home.elf) as the **last** entry of your
   autoload list, after kstuff, ShadowMountPlus and websrv. It is in `native/shelf/launcher` on your computer.
   - **With an `autoload.txt`:** copy it to the `ps5_autoloader` folder and put `home.elf` on the last line.
   - **In Payload Manager:** copy it to a USB drive, or open Payload Manager's page on your computer. Import it there, add it
     last on the Autoload tab, and save.

- **A paused game is never closed.** When you press the PS button in a game, nothing happens until you really close it. The
  same goes for any other app that is still open, such as the one you used for the jailbreak: close it, and this app opens.
- **Starting another game right after one?** This app opens two or three seconds after a game has ended, and waits when it sees
  another one coming. A game that you start from the home screen just then can still collide with it.
- **Rest mode** with this app open has not been tested yet, so close it before you use rest mode.
- **There is always a way out.** Close this app, and you stay on the console's home screen. The same goes for holding the PS
  button, unless you chose that it comes back after that.
- **To turn it off,** use the same switch. The program ends, and ends at once after the next restarts too, until you switch
  it on again. If it still opens, or complains, while the switch shows off, switch it on and off again once, or remove
  `home.elf` from your autoload list. To be rid of it, remove it from that list and delete the folder `/data/ps5-theme`.
- **After an update of this app,** switch it off and on once, and import `home.elf` again, or replace it in `ps5_autoloader`.
  Otherwise the old program goes on running. One from before the PS button choice was there also turns that back into
  _After a game_ at the next restart.
- If this app closes within ten seconds, twice in a row, it is not opened again until you open it yourself.

#### Back after the PS button

Holding the PS button always leads to the console's own home screen: to change that, Sony's software would have to be
patched, and this app never does that. Instead the small program notices it and brings this app back to the front about five
seconds later. A short press only opens the Control Centre, over this app, and does not count.
- **Want to stay on the home screen,** or go to the console's own settings, which count as the home screen here? Go to the
  home screen again within fifteen seconds after this app has come back, or close this app. It then stays away until you open
  it yourself or close a game.
- **From a paused game you do not come back.** The console closes a paused game when an app like this one opens, so nothing
  happens as long as another game or app is open.
- Neither does it come back once a game or another app is in front, when someone else has taken over, or when the console goes to
  rest mode. When anything is unclear, you stay where you are.
- **Starting a game from the home screen within those five seconds?** The console may not show yet that it is coming, and this
  app may then be in front of it until it has started.
- **It writes down what it saw** while this is on, in `/data/ps5-theme/home.log`: times, the title IDs of open games and why
  it did or did not come back. After 500 lines it begins anew. It stays on your console, and helps when it does not work.

### Extra details and screenshots

Optional: `game-details.json` in the app's own folder can give a game a `genre`, a `release` date and up to three
`screenshots`, which are file names in the `screenshots` folder beside it.

## Is it safe?

No homebrew is free of risk, but this app is built to stay out of the way:
- **It is an ordinary app.** It does not replace the home screen, or patch or install anything in the system. It does not
  open by itself unless you [set that up](#open-it-by-itself-like-a-home-screen). Close it and your console is as it was.
- **It writes to its own folder only.** It reads your list of games from ShadowMountPlus, and from Kraken Mount if you
  use that too, and play times, trophies, sounds, backgrounds, your user name and picture through websrv. _Show files_
  asks them for the names, sizes and dates of a game's files. It changes nothing there.
- **It is offline** until you switch artwork look-ups on.

**Two small payloads.** When you press ✕ on a game, a small helper is sent to your payload loader. It waits until this app
has closed, starts the game, brings it to the front and ends. It writes no files and does not touch the jailbreak. Like
every payload it is started with the loader's kernel access, so it carries the same small risk as any other. Switch off
_Start games from this app_ in Settings and it is never sent.

The other one is only there if you switch on _Open by itself_. It keeps running, also while you play. About once a second it
asks the console what is open, what is in front and whether it is going to sleep, and it opens this app when a game has
ended, or brings it back to the front. It never closes anything. In its own folder `/data/ps5-theme` it writes `home.txt`,
which holds your choice, and `home.log` while it [comes back after the PS button](#back-after-the-ps-button). Nothing else.

**If the 3D cases or the sounds cause trouble**, four things guard against it:
- _3D cases_ and _Sounds_ in Settings switch them off for good.
- Holding **L2 while the app opens** switches both off before any of their code runs.
- If the app closed before it drew its first shelf, both are off the next time and the app says so. Closing it by hand
  that early looks the same.
- If the shelf stops drawing for a few seconds, the flat shelf takes over.

## Turn it off or remove it

**Turn it off:** close it with the last button of the row at the bottom, or with the PS button like any other app.
Nothing keeps running, unless you switched on _Open by itself_: switch that off first.

**Remove it:**
1. If you used _Open by itself_: switch it off, take `home.elf` out of your autoload list, and delete `/data/ps5-theme`.
2. Close the app.
3. Run `pnpm exec prosperokit undeploy 192.168.1.50`.
4. Delete its tile on the console.
5. What it saved is in `/user/download/PPSA91671/download0.dat`: settings, your changes, play times and artwork, and your
   SteamGridDB key in plain text. If that file is still there, delete it too.

## Troubleshooting

| What you see                             | What to do                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| "Your installed games could not be read" | Start ShadowMountPlus 1.7 or newer. The app goes on asking for some minutes, and shows the games from last time until it has an answer. |
| A game does not start                    | Give it half a minute, as a busy console is asked again. Then check your payload loader, websrv and ShadowMountPlus.                    |
| "Something else is open"                 | Another game or app is still open. Close it and try again: this app never closes it for you.                                            |
| "3D cases and sounds are turned off"     | The app closed too early last time, or you held L2. Switch them on again in Settings.                                                   |
| No sounds                                | Start websrv, then open the app again. Not every game has music.                                                                        |
| No covers                                | Switch on _Look for artwork online_. A game that is not found can get one through Options → Cover.                                      |
| No play time or trophies                 | Start websrv. Trophies are shown for PS5 games only.                                                                                    |
| No button does anything                  | Wait a few seconds: the app keeps looking for the controller.                                                                           |
| "ran out of memory"                      | Hold L2 while the app opens, to start without 3D cases.                                                                                 |
| It does not open by itself               | Close every other app, also the one used for the jailbreak, and check the switch in Settings. Nothing else open? Restart the console.   |
| It does not return after the PS button   | Hold it until the home screen shows. After two failed tries it stops: switch it off and on in Settings. `home.log` says why.            |
| The app closes every time it opens       | Hold L2 while it opens. If that does not help, remove it.                                                                               |

## For developers

Built with [ProsperoKit](https://github.com/AdamGoodApp/prosperokit): React 19 and TanStack, Tailwind class names, a Rust
engine, and a software renderer for the cases.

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
| `native/shelf/launcher/`    | starts a game; `home.c` opens the app by itself. `build.sh` rebuilds both, `--check` compares them             |
| `prosperokit.config.ts`     | app name, title ID, icon, FTP port                                                                             |

Four things do not go through `gate.ts`: starting a game (`native/shelf/src/launcher.rs`), the switch for opening the app by
itself (`native/shelf/src/home.rs`), reading the console's sounds (`native/shelf/src/console_files.rs`), and the small
pictures to choose a cover from, which the engine fetches itself. There are none of those while online look-ups are off.

## Support

This is a free project made in spare time. If you enjoy it, you can buy me a coffee:

**[ko-fi.com/reinkaoss](https://ko-fi.com/reinkaoss)**

Found a bug? [Open an issue](https://github.com/reinkaoss/Kura-Launcher/issues) with your firmware, what you pressed and what
happened.

## Disclaimer

- **You use this software entirely at your own risk.** It comes as it is, without any warranty. I am not responsible or liable
  for any damage, loss of data or saves, crash, console that no longer works, ban, or any other problem that comes from
  using it.
- Running homebrew on a console may break the terms of service of its maker and may lead to a ban. That is your decision and
  your responsibility.
- This project contains no games, no firmware and no jailbreak, and does not help you get them. Use it only with games that
  you own, and follow the law where you live.
- It is an unofficial fan project. It is not affiliated with, endorsed or sponsored by Sony Interactive Entertainment,
  Nintendo, Microsoft, Sega or anyone else. All names, logos and trademarks belong to their owners.
- Covers, logos and backgrounds are not part of this repository. If you switch look-ups on, your console gets them from other
  sites, and they belong to their owners.

## Licence

[GPL-3.0-or-later](LICENSE), as a derivative of ProsperoKit and the PS5 native app kit. Sections 15 and 16 of the licence
contain the full disclaimer of warranty and limitation of liability.

The code that reads the console's sound files is based on [vgmstream](https://github.com/vgmstream/vgmstream) (ISC) and
[LibAtrac9](https://github.com/Thealexbarney/LibAtrac9) (MIT). Their notices are in
[`fonts/SOUND-CODE-LICENCES.txt`](fonts/SOUND-CODE-LICENCES.txt): that folder is copied into every build, so they come with
the app too.
