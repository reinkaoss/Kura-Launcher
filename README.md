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

<sub>The games in these pictures are made up. Yours show their own covers, backgrounds and logos.</sub>

> [!WARNING]
> **Use this at your own risk.** I am not responsible for anything that happens to your console, your
> games, your saves or your account. See the [disclaimer](#disclaimer).

> [!NOTE]
> **This is an early version, and testers are welcome.** Begin with the [quick start](#quick-start), then see
> [what works so far and what to try](#help-test-it).

**Contents:** [Quick start](#quick-start) · [Help test it](#help-test-it) · [What it does](#what-it-does) ·
[What you need](#what-you-need) · [Install](#install) · [Controls](#controls) · [Using it](#using-it) ·
[Use it as your home screen](#use-it-as-your-home-screen) · [Is it safe?](#is-it-safe) ·
[Turn it off or remove it](#turn-it-off-or-remove-it) · [Troubleshooting](#troubleshooting) · [No piracy](#no-piracy) ·
[For developers](#for-developers) · [Support](#support) · [Disclaimer](#disclaimer) · [Licence](#licence)

## Quick start

1. **Jailbreak your PS5** as you always do. Then start ShadowMountPlus, websrv and an FTP server on it
   ([what each one is for](#what-you-need)).
2. **Copy the app to the console.** No building needed: see [Install](#install).
3. **Open _Kura Launcher_** from the home screen. Your games appear after a few seconds.
4. **Answer one question:** may the app look for covers online?
   - _Look for covers_: they appear one after the other. The first time takes a few minutes.
   - _Not now_: nothing goes online. Your games show their own icon, or a case with the title on it.
5. **Look around.** Left and Right choose a game, **✕** starts it, **Options** has everything else for that game, and
   **△** changes the view. Here are [all buttons](#controls).

> [!TIP]
> **Does it close by itself, or does the picture freeze?** Hold **L2** while you open it. It then starts with a flat shelf
> and without sounds. Switch _3D cases_ and _Sounds_ on again in Settings, one at a time, to find out which one it was.

## Help test it

### What works so far

Tested on one PS5 with firmware 13.60:

| What                                                                  | On a real console                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Showcase, Bookshelf and Disc in 3D                                    | ✅ Works                                                           |
| Covers, backgrounds, sounds and game music                            | ✅ Works                                                           |
| Starting a game, and _Show files_                                     | ✅ Works                                                           |
| Coming back after a game ([home screen](#use-it-as-your-home-screen)) | ✅ Works                                                           |
| Coming back after the PS button                                       | ⚠️ Worked twice, then stayed away. Changed since, not tested again |
| The new look in the pictures above, and the question about covers     | ❔ Not tested yet                                                  |
| Opening by itself after the jailbreak                                 | ❔ Not tested yet                                                  |
| Rest mode while the app is open                                       | ❔ Not tested yet: close the app first                             |
| Other firmware                                                        | ❔ Not tested yet. Above 13.60, starting games may not work        |

### What to try

One thing at a time, so that you know what caused a problem:
1. **Your games.** Are they all there, and under the right console?
2. **Start a game** with ✕. Close it, open this app again: is it still on the same game?
3. **Views.** Press △, then _View_, and try each one. Hold Left or Right: does it stay smooth?
4. **Options** on a game: change its console, choose another cover, open _Show files_.
5. **Details** with □, and **Cinema** with R2.
6. **Last of all:** [use it as your home screen](#use-it-as-your-home-screen). First only the switch, with one game. Leave the
   autoload list for later.

### Found a problem?

[Open an issue](https://github.com/reinkaoss/Kura-Launcher/issues) and write down:
- your firmware, and what you jailbreak with;
- which programs were running: ShadowMountPlus, websrv, your payload loader;
- what you pressed, what happened, and what you expected. A photo of the screen helps;
- whether it happens again, and whether it also happens when you hold L2 while the app opens.

<details>
<summary><b>Where the logs are</b></summary>

You only need them if someone asks. Get them by FTP, and read them before you post them: they name your games and may
contain addresses in your home network.
- The app: `/mnt/sandbox/PPSA91671_000/download0/prosperokit.log`, only there while the app is open.
- _Use as home screen_: `/data/ps5-theme/home.log`.

</details>

## What it does

- **3D cases** in the shape of each console's real box, from the NES to the PS5, or a flat shelf if you prefer.
- **Starts your games** with ✕. This app closes, the console's own home screen shows for a moment, and the game opens.
- **Puts games under the right console.** An N64 game installed as a package is listed as a PS4 or PS5 game.
  Move it to N64 and it gets an N64 box on the N64 tab.
- **Finds covers, backgrounds, logos and descriptions** by itself, if you let it go online.
- **Shows play time, last played and trophies** of the selected game.
- **Seven views:** Showcase, Bookshelf, Disc, Gallery, Compact, List and Orbit, chosen for each tab.
- **Your own order:** rename, move and hide tabs, make collections, sort, filter, pin, rate, and mark games as
  playing, completed or abandoned.
- **Media tab** for homebrew and media apps.
- **Cinema mode** that shows your games on the whole screen, one after the other.

|                                                                                                                                |                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The page of a game, with its story, play time and a table of its trophies](docs/screenshots/details.jpg)<br>**Game details** | ![Choosing Nintendo 64 for a game that was detected as PS4: the case is now an N64 box](docs/screenshots/console.jpg)<br>**Pick the right console** |
| ![Covers in rows of seven](docs/screenshots/gallery.jpg)<br>**Gallery view**                                                   | ![Games in a list, with the selected cover beside it](docs/screenshots/list.jpg)<br>**List view**                                                   |
| ![The list of views, with the one in focus shown beside it](docs/screenshots/view.jpg)<br>**Choose a view**                    | ![The page to rename, move and hide tabs](docs/screenshots/tabs.jpg)<br>**Customise tabs**                                                          |
| ![The settings page](docs/screenshots/settings.jpg)<br>**Settings**                                                            | ![The picture of a game on the whole screen, and how long it was played](docs/screenshots/cinema.jpg)<br>**Cinema**                                 |

## What you need

A PS5 that is already jailbroken, with these running on it:

| Program                                                                                  | Needed?            | What for                                                            |
| ---------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------- |
| [ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus) 1.7 or newer               | **Yes**            | Puts the app on the home screen and lists your games                |
| An FTP server, such as [ftpsrv](https://github.com/ps5-payload-dev/ftpsrv)               | **To install**     | Copies the app to the console (port 2121)                           |
| A payload loader, such as [elfldr](https://github.com/ps5-payload-dev/elfldr), or websrv | **To start games** | Opens the game when you press ✕ (port 9021)                         |
| [websrv](https://github.com/ps5-payload-dev/websrv), best 0.35 or newer                  | Recommended        | Backgrounds, sounds, game music, play time and trophies (port 8080) |

Most jailbreaks already run a payload loader. For the backgrounds of PS5 games, Kraken Mount (port 8097) works too.

**Firmware:** starting games through the payload loader works **up to 13.60**. On newer firmware the app says that the game
did not start, and you can still start it from the console's own home screen.

## Install

**Ready-made, without building anything:**
1. Sign in to GitHub and open the [list of finished builds](https://github.com/reinkaoss/Kura-Launcher/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess).
   Click the one at the top. Under _Artifacts_, at the bottom of that page, download **ps5-package**.
2. Unzip it, then unzip the `PPSA91671.zip` inside. You now have a folder called `PPSA91671`.
3. If the app is open on the console, close it.
4. Connect an FTP program, such as FileZilla, to the IP address of your console, port 2121. Copy the **whole folder**
   to `/data/homebrew/`, so that you get `/data/homebrew/PPSA91671`.
5. Wait for ShadowMountPlus to add **Kura Launcher** to the home screen.

If the copy is interrupted, copy the folder again before you open the app.

<details>
<summary><b>Or build it yourself</b></summary>

You need [Node.js](https://nodejs.org) 22.18 or newer, [pnpm](https://pnpm.io), and [Docker](https://www.docker.com), which
must be running. The desktop preview also needs [Rust](https://rustup.rs).

```sh
git clone https://github.com/reinkaoss/Kura-Launcher.git
cd Kura-Launcher
pnpm install
pnpm deploy 192.168.1.50   # the IP address of your console, with the app closed
```

The last line builds the app and copies it to the console. To check your setup first, run
`pnpm exec prosperokit doctor --ps5 192.168.1.50`.

</details>

**Update it** the same way: close the app and copy the new folder over the old one. What you saved stays. If you use it as
your home screen, [switch that off and on once](#use-it-as-your-home-screen) afterwards.

<details>
<summary><b>Does it still show an old name or icon?</b></summary>

The app was called _My Console Ui_ before. Your console goes on showing the old name and icon, because ShadowMountPlus adds
an app only once. To see the new ones, [remove it](#turn-it-off-or-remove-it), but leave out the last step, and install it
again. The console may delete your settings and covers along with the tile all the same.

</details>

## Controls

| Button       | What it does                                                         |
| ------------ | -------------------------------------------------------------------- |
| ✕            | Start the selected game                                              |
| Options      | Play, details, files, collections, console, rename, cover, pin, hide |
| Left / Right | Previous or next game. Hold to go faster                             |
| L1 / R1      | Previous or next tab                                                 |
| □            | Game details, with your trophies                                     |
| △            | View: choose a view, sort and filter                                 |
| R2           | Cinema: your games on the whole screen, one after the other          |
| Touchpad, ○  | The menu at the bottom, and back                                     |
| L2           | Hold it while the app opens: safe start, without 3D and sounds       |
- **Down** opens the details in Showcase, Bookshelf and Disc. In Gallery, Compact and List, Up and Down move between the rows,
  and Down from the last row leads to the menu. In Orbit, Up and Down switch tabs.
- **In the desktop preview:** arrows to move, Enter = ✕, Esc = ○, Space = □, Tab = △, Q / E = L1 / R1,
  Z / C = L2 / R2, F1 = Options, F2 = touchpad. A controller connected to your computer works too.

## Using it

### A game under the wrong console

Press **Options → Console** and pick the right one. The game moves to that console's tab, gets that console's box,
and still starts with ✕. _Undo my changes_ puts back what was detected.

With online look-ups on, most of Nintendo's own games are recognised without that. If a game has a Switch remake
and an older original, the remake is chosen. What you choose yourself always wins.

### Covers, backgrounds and logos

The app asks once, the first time it lists your games, whether to look for covers online. You can change your answer with
**Settings → Look for artwork online**. While it is on, each game is looked up once, and what is found is kept on the
console. While it is off, a game shows the icon from its tile, or a case with its title printed on it.
- **Covers:** scans of printed boxes first, then libretro, Steam and Nintendo's site.
- **Backgrounds and logos:** the background of an installed game is the one of your console's own home screen, if websrv
  or Kraken Mount can hand it out. For the rest: SteamGridDB if you enter your own free key in Settings, then Nintendo's site,
  Steam, libretro and Wikimedia Commons.
- **Descriptions:** a set that comes with the app, then Nintendo's site, Steam and Wikipedia.

**To choose a cover yourself,** press **Options → Cover**. A cover that you chose is never replaced.

**Privacy:** the titles of your games are sent to those sites to search for them. PlayStation's own sites are never
contacted from a console.

### Views, tabs and collections

- **Change the view:** △, then _View_. Each one is shown beside the list as you move to it. ✕ keeps it for this tab, △ for
  every tab, and ○ goes back to the one you had.
- **Sort and filter:** △. A filter lasts until you close the app.
- **Collections:** _Options → Collections_ adds the selected game to one.
- **Customise tabs,** in the menu: rename, move and hide tabs, change the view of each one, or make a collection.
- **Media** holds what is not a game: anything whose title ID is not that of a retail game. _Options → Console_ moves a
  title in or out of it.
- **Settings → Appearance** has four presets (Classic, Minimal, Collector, Cinematic), what is behind the cases, logos in the
  place of titles, the size of the 3D cases, the space between covers, and when Cinema starts by itself.

In Disc, only consoles with loose discs have one: not cards or cartridges, nor the UMDs of the PSP.

### The menu at the bottom

![Home, Continue playing, Search, Messages, Cinema, Customise tabs, online artwork, Settings, profile, and close](docs/screenshots/row.jpg)

Press ○ or the touchpad. From left to right: Home, Continue playing, Search, Messages (the last three things the app told
you), Cinema, Customise tabs, online artwork, Settings, profile, and close this app. A red dot at _Menu_ means that there is a
new message. The PS button still opens the console's own Control Centre.

The controller's light takes the colour of the selected game on the 3D shelf. Switch that off in Settings if you like.

### Sounds and music

Moving, selecting and going back sound as they do on your console, and a game that has music on the home screen plays it
here too, a moment after you select it. Both are read from your own console through websrv each time the app opens, and none
of them are in this repository. Without websrv the app is silent. _Sounds_ in Settings switches either of them off, or both.

### Show files

**Options → Show files** opens a read-only listing of the folder that a game is in, as ShadowMountPlus reports it. Press ✕ to
open a folder or to see the size and date of a file, and ○ to go up or close. No file is opened or changed. Installed games
may need websrv.

<details>
<summary><b>More: games you do not have installed, genres and screenshots, sounds in the preview</b></summary>

- **Games you own but have not installed:** list them in `games.json`, by console, before you build. Settings can then show or
  hide them. Give a game an `"about"` to write its description yourself. The list is empty at first; `samples.json` shows how
  it is written.
- **Extra details:** `game-details.json` in the app's own folder can give a game a `genre`, a `release` date and up to three
  `screenshots`, which are file names in the `screenshots` folder beside it.
- **Sounds in the desktop preview:** it is silent, unless you give it the address of a console on your own network on which
  websrv is running: `SHELF_CONSOLE=192.168.1.50 pnpm preview`. The music of games plays on the console only.

</details>

## Use it as your home screen

Optional, and off until you switch it on. The app then comes back by itself:
- two or three seconds after you close a game;
- about five seconds after you hold the PS button in it;
- about ten seconds after a jailbreak, if you also do step 2.

The console's own home screen stays as it is: this app only opens in front of it.
1. **Turn on _Use as home screen_** in Settings. This works until you restart the console.
2. **To have it after every jailbreak too,** add [`home.elf`](native/shelf/launcher/home.elf) as the **last** entry of your
   autoload list, after kstuff, ShadowMountPlus and websrv. Download it from that link.
   - **With an `autoload.txt`:** copy it to the `ps5_autoloader` folder and put `home.elf` on the last line.
   - **In Payload Manager:** import it from a USB drive, or on Payload Manager's page on your computer. Add it last on the
     Autoload tab, and save. Turn off its auto browser open too: with that on, this app opens only once you close the browser.

**Good to know**
- **To stay on the console's own home screen,** close this app, or hold the PS button again within six seconds after it has
  come back. It then stays away until you open it yourself or close a game.
- **A paused game is never closed.** As long as a game or another app is open, nothing happens. That includes the app you used
  for the jailbreak: close it, and this app opens.
- **Close this app before you use rest mode.** The two have not been tested together yet.
- **To turn it off,** use the same switch. It stays off after a restart too.
- **After an update of this app,** switch it off and on once, and replace `home.elf` where you put it. Otherwise the old
  program goes on running.

<details>
<summary><b>How it works, and what can still go wrong</b></summary>

- The switch starts a small program that looks about once a second at what is open. Holding the PS button always leads to the
  console's own home screen: to change that, Sony's software would have to be patched, and this app never does that. The
  program notices it instead, and brings this app back to the front. A short press only opens the Control Centre and does
  not count.
- **Starting another game right after one?** It waits when it sees another one coming. A game that you start from the
  console's home screen just before this app comes back can still collide with it: this app may be in front of it until the
  game has started.
- It does not come back once a game or another app is in front, when someone else has taken over, or when the console goes to
  rest mode. When anything is unclear, you stay where you are. The console's own settings count as the home screen here.
- If this app closes within ten seconds, twice in a row, it is not opened again until you open it yourself.
- While it is on, it writes down what it saw in `/data/ps5-theme/home.log`: times, the title IDs of open games, and why it
  did or did not come back. After 500 lines it begins anew. It stays on your console.
- If it still opens while the switch shows off, switch it on and off again once, or take `home.elf` out of your autoload list.

</details>

## Is it safe?

No homebrew is free of risk, but this app is built to stay out of the way:
- **It is an ordinary app.** It does not replace the home screen, or patch or install anything in the system. It does not
  open by itself unless you [set that up](#use-it-as-your-home-screen). Close it and your console is as it was.
- **It writes to its own folder only.** It reads your list of games from ShadowMountPlus, and from Kraken Mount if you
  use that too, and play times, trophies, sounds, backgrounds, your user name and picture through websrv. _Show files_
  asks them for the names, sizes and dates of a game's files. It changes nothing there.
- **It is offline** until you say yes to looking for covers.

**If the 3D cases or the sounds cause trouble**, four things guard against it:
- _3D cases_ and _Sounds_ in Settings switch them off for good.
- Holding **L2 while the app opens** switches both off before any of their code runs.
- If the app closed before it drew its first shelf, both are off the next time and the app says so. Closing it by hand
  that early looks the same.
- If the shelf stops drawing for a few seconds, the flat shelf takes over.

<details>
<summary><b>The two small payloads it uses</b></summary>

- **To start a game:** when you press ✕, a small helper is sent to your payload loader. It waits until this app has closed,
  starts the game, brings it to the front and ends. It writes no files and does not touch the jailbreak. Switch off _Start
  games from this app_ in Settings and it is never sent.
- **To come back:** only if you switch on _Use as home screen_. It keeps running, also while you play. It asks the console what
  is open, what is in front and whether it is going to sleep, and it opens this app or brings it back to the front. It never
  closes anything. In its own folder `/data/ps5-theme` it writes `home.txt`, which holds your choice, and `home.log`.

Like every payload they are started with the loader's kernel access, so they carry the same small risk as any other.

</details>

## Turn it off or remove it

**Turn it off:** close it with the last button of the menu at the bottom, or with the PS button like any other app.
Nothing keeps running, unless you switched on _Use as home screen_: switch that off first.

**Remove it:**
1. If you used _Use as home screen_: switch it off, take `home.elf` out of your autoload list, and delete `/data/ps5-theme`.
2. Close the app.
3. Delete the folder `/data/homebrew/PPSA91671` by FTP.
4. Delete its tile on the console.
5. What it saved is in `/user/download/PPSA91671/download0.dat`: settings, your changes, play times and artwork, and your
   SteamGridDB key in plain text. If that file is still there, delete it too.

## Troubleshooting

| What you see                             | What to do                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The app closes every time it opens       | Hold L2 while it opens. If that does not help, remove it.                                                                               |
| "ran out of memory"                      | Hold L2 while the app opens, to start without 3D cases.                                                                                 |
| "3D cases and sounds are turned off"     | The app closed too early last time, or you held L2. Switch them on again in Settings.                                                   |
| "Your installed games could not be read" | Start ShadowMountPlus 1.7 or newer. The app goes on asking for some minutes, and shows the games from last time until it has an answer. |
| No button does anything                  | Wait a few seconds: the app keeps looking for the controller.                                                                           |
| A game does not start                    | Give it half a minute, as a busy console is asked again. Then check your payload loader, websrv and ShadowMountPlus.                    |
| "Something else is open"                 | Another game or app is still open. Close it and try again: this app never closes it for you.                                            |
| No covers                                | Switch on _Look for artwork online_ in Settings. A game that is not found can get one through Options → Cover.                          |
| No background on some games              | Start websrv, then open the app again.                                                                                                  |
| No sounds                                | Start websrv, then open the app again. Not every game has music.                                                                        |
| No play time or trophies                 | Start websrv. Trophies are shown for PS5 games only.                                                                                    |
| It does not open by itself               | Close every other app, also the one used for the jailbreak, and check the switch in Settings. Nothing else open? Restart the console.   |
| It does not return after the PS button   | Hold it until the home screen shows. After two failed tries it stops: switch it off and on in Settings. `home.log` says why.            |

## No piracy

**This project has nothing to do with piracy.** It is a different look for the games that are already on your console.
- It contains no games, and it does not list, link to, download or install any.
- It does not remove or get around copy protection, and it contains no jailbreak.
- It is meant for homebrew and for your own backups of games that you own.
- When artwork look-ups are on, it asks for pictures and descriptions only, never for games.

Please do not ask here where to get games: such issues will be closed. Versions of this app that were changed to offer or
download games are not mine, and I do not support them.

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

Found a bug? Here is [what to write down](#found-a-problem).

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
