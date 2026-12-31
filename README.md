# Kura Launcher

<img src="branding/logo.webp" width="220" alt="The logo of Kura Launcher">

Your games as 3D cases on a jailbroken PS5. It looks like a theme, opens like any other app, and changes nothing about your
console. _Kura_ (蔵) is Japanese for the storehouse in which a family kept what it valued.

![Moving picture of Showcase: the selected game is a big 3D case in the middle. The cases slide past and the background changes with the game](docs/screenshots/showcase.webp)

|                                                                                                                                                                                 |                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Moving picture of Bookshelf: every game stands with its spine to the front, and the selected one comes out and turns round](docs/screenshots/bookshelf.webp)<br>**Bookshelf** | ![Moving picture of Disc: one case with its disc half way out, over the picture of the game, and all covers in a row below](docs/screenshots/disc.webp)<br>**Disc**                                  |
| ![Moving picture of Orbit: the cases turn in a ring around the selected game](docs/screenshots/orbit.webp)<br>**Orbit**                                                         | ![Moving picture of a game that was detected as PS4: with Nintendo 64 chosen in its menu, its case becomes an N64 box, with that cover](docs/screenshots/console.webp)<br>**Pick the right console** |

<sub>The games in these pictures are made up. Yours show their own covers, backgrounds and logos.</sub>

> [!WARNING]
> **This is an early version. Use it at your own risk.** I am not responsible for anything that happens to your console, your
> games, your saves or your account. See the [disclaimer](#disclaimer).

**Start here:** [1. What you need](#1-what-you-need) · [2. Install it](#2-install-it) · [3. Open it](#3-open-it) ·
[4. Help test it](#4-help-test-it) · [5. Tell me what happened](#5-tell-me-what-happened)

**Look up:** [Buttons](#buttons) · [Use it as your home screen](#use-it-as-your-home-screen) ·
[Something is wrong](#something-is-wrong) · [What it can do](#what-it-can-do) · [Is it safe?](#is-it-safe) ·
[Turn it off or remove it](#turn-it-off-or-remove-it) · [No piracy](#no-piracy) · [Guide](docs/guide.md) ·
[Developing](docs/developing.md)

## 1. What you need

A PS5 that is already jailbroken, on firmware **13.60 or older**, with these programs running on it:

| Program                                                                       | Needed?                 | What for                                                    |
| ----------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------- |
| [ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus) 1.7 or newer    | **Yes**                 | Puts the app on the home screen and lists your games        |
| An FTP server, such as [ftpsrv](https://github.com/ps5-payload-dev/ftpsrv)    | **Yes**, to install     | Lets you copy the app to the console                        |
| A payload loader, such as [elfldr](https://github.com/ps5-payload-dev/elfldr) | **Yes**, to start games | Many jailbreaks already run one. websrv can start games too |
| [websrv](https://github.com/ps5-payload-dev/websrv), best 0.35 or newer       | Recommended             | Backgrounds, sounds, game music, play time and trophies     |

On newer firmware the app may open, but games have to be started from the console's own home screen.

## 2. Install it

You do not have to build anything, and there is no payload for you to send.
1. Open the [latest release](https://github.com/reinkaoss/Kura-Launcher/releases/latest) and download the file whose
   name starts with `Kura-Launcher` under _Assets_, not _Source code_.
2. Unzip it. You now have a folder called `PPSA91671`.
3. Connect an FTP program, such as FileZilla, to the IP address of your console, port 2121.
4. Copy the **whole folder** into `/data/homebrew/`, so that you get `/data/homebrew/PPSA91671`. If the copy is interrupted,
   copy it again before you open the app.
5. Wait for ShadowMountPlus to add **Kura Launcher** to the home screen.

That is all. It is an app that you open from the home screen, like a game. Nothing is added to your jailbreak or to the
list of payloads that it starts.

**To update it,** close the app and copy the new folder over the old one. What you saved stays. Settings shows your
version at the top right, and with _Look for artwork online_ switched on it also says there when a newer release is out.

## 3. Open it

1. Start your jailbreak as always, then open **Kura Launcher** from the home screen. Your games appear after a few seconds.
2. It asks once whether to look for covers online. _Look for covers_ takes a few minutes the first time. With _Not now_ nothing
   goes online, and your games show their own icon, or a case with the title on it.
3. Left and Right choose a game, **✕** starts it, **Options** has everything else for that game.

> [!TIP]
> **Does it close by itself, or does the picture freeze?** Hold **L2** while you open it. It then starts without 3D and
> without sounds. Switch them on again in Settings, one at a time, to find out which one it was.

## 4. Help test it

Go from top to bottom, one thing at a time. That way you know what caused a problem.

✅ works on my PS5 (firmware 13.60) · 🧪 not tried on a console yet: **your result helps most here**

|     | Try this                                    | This should happen                                                                                          | So far                            |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | Look through your games                     | They are all there, each under the right console                                                            | ✅                                |
| 2   | Answer _Look for covers_                    | Covers, backgrounds and logos appear one after the other, and you are not asked again                       | 🧪 The question is new. Covers ✅ |
| 3   | Select a game and wait a moment             | You hear its music, if it has any, and your console's own sounds when you move                              | ✅ Music. 🧪 The sounds           |
| 4   | Press **✕** on a game                       | The game's picture, then the game. One that ShadowMountPlus mounts shows the home screen for a moment first | ✅                                |
| 5   | Close that game and open the app again      | It is still on the same game                                                                                | 🧪                                |
| 6   | Press **△**, then _View_, and try each one  | Holding Left or Right stays smooth                                                                          | ✅                                |
| 7   | Press **□**, then go back and press **R2**  | The page of the game with its trophies, then its picture on the whole screen                                | ✅                                |
| 8   | **Options → Console**, and pick another one | The game gets that console's box and moves to its tab. _Undo my changes_ puts it back                       | 🧪                                |
| 9   | **Options → Show files**                    | You see the folder of the game. Nothing in it can be changed                                                | ✅                                |

**Only when all of that works,** try it [as your home screen](#use-it-as-your-home-screen):

|     | Try this                                                                                 | This should happen                                                            | So far |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------ |
| 10  | Switch on _Use as home screen_ in Settings, start a game and close it                    | The app is back a few seconds after the game has gone                         | ✅     |
| 11  | Hold the PS button in the app, then wait                                                 | The app is back about three seconds later, as you left it                     | ✅     |
| 12  | Leave the switch on, restart the console, jailbreak it, open the app, then open Settings | The switch is on again by itself. Hold the PS button then: the app comes back | ✅     |

**Leave rest mode out for now:** close the app before you use it.

## 5. Tell me what happened

It helps to hear what works too. [Open an issue](https://github.com/reinkaoss/Kura-Launcher/issues/new) and copy this into it:

```text
Kura Launcher (the release you downloaded, for example 0.0.1):
Firmware:
Jailbreak:
Running (ShadowMountPlus, websrv, payload loader, with versions if you know them):
Number of the test, or what I pressed:
What happened:
What I expected:
Does it happen again? Also when I hold L2 while the app opens?
```

A photo of the screen helps. If I ask for a log, get it by FTP, and read it before you post it: it names your games and may
contain addresses in your home network.
- The app, only while it is open: `/mnt/sandbox/PPSA91671_000/download0/prosperokit.log`
- _Use as home screen_: `/data/ps5-theme/home.log`, and beside it `home.old.log` for the time before the last restart and
  `launch.log` for the start of a game

## Buttons

| Button       | What it does                                                         |
| ------------ | -------------------------------------------------------------------- |
| Left / Right | Previous or next game. Hold to go faster                             |
| ✕            | Start the selected game                                              |
| Options      | Play, details, files, collections, console, rename, cover, pin, hide |
| L1 / R1      | Previous or next tab                                                 |
| △            | Choose a view, sort and filter                                       |
| □            | Game details, with your trophies                                     |
| R2           | Cinema: your games on the whole screen, one after the other          |
| Touchpad, ○  | The menu at the bottom, and back                                     |
| L2           | Hold it while the app opens: safe start, without 3D and sounds       |

## Use it as your home screen

Optional, and off until you switch it on. The console's own home screen stays as it is: this app only opens in front of it.

**Turn on _Use as home screen_** in Settings. The app then comes back when you close a game, and when you hold the PS button
in it.

**After a restart of the console,** start your jailbreak as always and open Kura Launcher once. It switches this on again by
itself: about ten seconds after your games have appeared, or at once when you open Settings or start a game. Until then
the switch reads off. A safe start (L2 held while the app opens) leaves it off: use the switch then. So does _Start games
from this app_ switched off, and there the app tells you.

**Good to know**
- **To stay on the console's own home screen,** close this app, or hold the PS button again within six seconds after it has
  come back.
- **A paused game is never closed.** While a game or another app is open, nothing happens. That includes the app you used for the
  jailbreak: close it first.
- **After an update,** open the app once: it replaces the older helper that still runs.
- **Before you start a game from the console's own home screen,** close this app if that game is mounted from an image
  (`.exfat`, `.ffpkg`). Changing from one mounted app to another
  [has frozen consoles](https://github.com/drakmor/ShadowMountPlus/issues/184).
- **You still see the console's home screen for a moment** when a game closes, and when a game starts that ShadowMountPlus
  mounts. Sony's software shows it while it closes one app and opens the next, and this app does not patch that. Games that
  are installed open straight from the app.
- **To turn it off,** use the same switch. It stays off after a restart too.

More about [how it works and what can still go wrong](docs/guide.md#how-use-as-home-screen-works). The guide also says how
the app could [open by itself after the jailbreak](docs/guide.md#opening-by-itself-after-the-jailbreak), which nobody has
tried on a console yet.

## Something is wrong

| What you see                             | What to do                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The app closes every time it opens       | Hold L2 while it opens. If that does not help, remove it.                                                                               |
| "ran out of memory"                      | Hold L2 while the app opens, to start without 3D cases.                                                                                 |
| "3D cases and sounds are turned off"     | The app closed too early last time, or you held L2. Switch them on again in Settings.                                                   |
| "Your installed games could not be read" | Start ShadowMountPlus 1.7 or newer. The app goes on asking for some minutes, and shows the games from last time until it has an answer. |
| No button does anything                  | Wait a few seconds: the app keeps looking for the controller.                                                                           |
| A game does not start                    | Give it half a minute. Check that _Start games from this app_ is on in Settings, then your payload loader and ShadowMountPlus.          |
| "Something else is open"                 | Another game or app is open or starting. Close it and try again: this app never closes it for you.                                      |
| "did not stay open"                      | The game closed itself right after it started. With _Use as home screen_ on, this app comes back by itself.                             |
| No covers                                | Switch on _Look for artwork online_ in Settings. A game that is not found can get one through Options → Cover.                          |
| No background on some games              | Start websrv, then open the app again.                                                                                                  |
| No sounds                                | Start websrv, then open the app again. Not every game has music.                                                                        |
| No play time or trophies                 | Start websrv. Trophies are shown for PS5 games only.                                                                                    |
| “Use as home screen” is not on yet       | The message says why. If no payload loader runs, start it and open the app again, or use the switch in Settings.                        |
| It does not come back after a game       | Close every other app, the browser too, and check the switch in Settings. Nothing else open? Restart the console.                       |
| It does not return after the PS button   | Hold it until the home screen shows. After two failed tries it stops: switch it off and on in Settings. `home.log` says why.            |
| “does not open by itself”                | That is _Use as home screen_, which has stopped: the message says why. Open the app yourself, then check the switch in Settings.        |

## What it can do

- **3D cases** in the shape of each console's real box, from the NES to the PS5, or a flat shelf if you prefer.
- **Seven views:** Showcase, Bookshelf, Disc, Gallery, Compact, List and Orbit, chosen for each tab.
- **Finds covers, backgrounds, logos and descriptions** by itself, if you let it go online.
- **Puts games under the right console.** An N64 game installed as a package is listed as a PS4 or PS5 game. Move it to N64,
  and it gets an N64 box on the N64 tab.
- **Play time, last played and trophies** of the selected game.
- **Your own order:** rename, move and hide tabs, make collections, sort, filter, pin and rate.
- **Cinema,** and a **Media tab** for homebrew and media apps.

The [guide](docs/guide.md) explains each of them.

|                                                                                                                                                    |                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ![Moving picture of the list of views: the one in focus is shown at once beside it](docs/screenshots/views.webp)<br>**Seven views to choose from** | ![The page of a game, with its story, play time and a table of its trophies](docs/screenshots/details.jpg)<br>**Game details** |
| ![Games in a list, with the selected cover beside it](docs/screenshots/list.jpg)<br>**List view**                                                  | ![The page to rename, move and hide tabs](docs/screenshots/tabs.jpg)<br>**Customise tabs**                                     |
| ![The settings page](docs/screenshots/settings.jpg)<br>**Settings, in the desktop preview**                                                        | ![The picture of a game on the whole screen, and how long it was played](docs/screenshots/cinema.jpg)<br>**Cinema**            |

## Is it safe?

No homebrew is free of risk, but this app is built to stay out of the way:
- **It is an ordinary app.** It does not replace the home screen, or patch or install anything in the system. Close it and your
  console is as it was.
- **It writes to its own folders only.** What it reads from the console, such as your list of games, play times and sounds, it
  does not change.
- **It is offline** until you say yes to looking for covers. Then the titles of your games are sent to sites such as Steam,
  Nintendo and Wikipedia. PlayStation's own sites are never contacted from a console.
- **It uses two small payloads:** one starts the game you pressed ✕ on, the other is only there if you use the app as your home
  screen. Like every payload they run with kernel access, so they carry the same small risk as any other. Neither changes the
  jailbreak. [What they do](docs/guide.md#the-two-small-payloads).

## Turn it off or remove it

**Turn it off:** close it with the last button of the menu at the bottom, or with the PS button like any other app.
Nothing keeps running, unless you switched on _Use as home screen_: switch that off first.

**Remove it:**
1. If you used _Use as home screen_: switch it off and delete `/data/ps5-theme`. If you ever put `home.elf` in an autoload
   list, take it out.
2. Close the app.
3. Delete the folder `/data/homebrew/PPSA91671` by FTP.
4. Delete its tile on the console. That also deletes what the app saved: settings, your changes, play times, artwork and your
   SteamGridDB key.
5. Check that `/user/download/PPSA91671` is gone, and delete it if not.

## No piracy

**This project has nothing to do with piracy.** It is a different look for the games that are already on your console.
- It contains no games, and it does not list, link to, download or install any.
- It does not remove or get around copy protection, and it contains no jailbreak.
- It is meant for homebrew and for your own backups of games that you own.
- When artwork look-ups are on, it asks for pictures and descriptions only, never for games.

Please do not ask here where to get games: such issues will be closed. Versions of this app that were changed to offer or
download games are not mine, and I do not support them.

## Support

This is a free project made in spare time. If you enjoy it, you can buy me a coffee:

[![Support me on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/reinkaoss)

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
