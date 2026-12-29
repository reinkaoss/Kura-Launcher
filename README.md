# Kura Launcher

<img src="branding/logo.webp" width="220" alt="The logo of Kura Launcher">

Your games as 3D cases on a jailbroken PS5. It looks like a theme, opens like any other app, and changes nothing about your
console. _Kura_ (蔵) is Japanese for the storehouse in which a family kept what it valued.

![Showcase: the selected game as a big 3D case in the middle, with its title, play time and the Play button below](docs/screenshots/showcase.jpg)

|                                                                                                                                    |                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| ![Bookshelf: every game side by side with its spine to the front, and the selected one pulled out](docs/screenshots/bookshelf.jpg) | ![Disc: one case with its disc half way out, over the picture of the game, and all covers in a row below](docs/screenshots/disc.jpg) |

<sub>The games in these pictures are made up. Yours show their own covers, backgrounds and logos.</sub>

> [!WARNING]
> **This is an early version. Use it at your own risk.** I am not responsible for anything that happens to your console, your
> games, your saves or your account. See the [disclaimer](#disclaimer).
>
> **The newest build has a new look that has not run on a console yet.** If it does not open, hold **L2** while it starts.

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

You do not have to build anything.
1. Sign in to GitHub and open the [list of finished builds](https://github.com/reinkaoss/Kura-Launcher/actions/workflows/ci.yml?query=branch%3Amain+is%3Asuccess).
   Click the one at the top. Under _Artifacts_, at the bottom of that page, download **ps5-package**.
2. Unzip it, then unzip the `PPSA91671.zip` inside. You now have a folder called `PPSA91671`.
3. Connect an FTP program, such as FileZilla, to the IP address of your console, port 2121.
4. Copy the **whole folder** into `/data/homebrew/`, so that you get `/data/homebrew/PPSA91671`. If the copy is interrupted,
   copy it again before you open the app.
5. Wait for ShadowMountPlus to add **Kura Launcher** to the home screen.

**To update it,** close the app and copy the new folder over the old one. What you saved stays.

## 3. Open it

1. Open **Kura Launcher** from the home screen. Your games appear after a few seconds.
2. It asks once whether to look for covers online. _Look for covers_ takes a few minutes the first time. With _Not now_ nothing
   goes online, and your games show their own icon, or a case with the title on it.
3. Left and Right choose a game, **✕** starts it, **Options** has everything else for that game.

> [!TIP]
> **Does it close by itself, or does the picture freeze?** Hold **L2** while you open it. It then starts without 3D and
> without sounds. Switch them on again in Settings, one at a time, to find out which one it was.

## 4. Help test it

Go from top to bottom, one thing at a time. That way you know what caused a problem.

✅ works on my PS5 (firmware 13.60) · ⚠️ not always · 🧪 not tried on a console yet: **your result helps most here**

The look is new since 29/12/2026. The ✅ are from the version just before it, so it also helps to hear that they still work.

|     | Try this                                    | This should happen                                                                    | So far                                      |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | Look through your games                     | They are all there, each under the right console                                      | ✅                                          |
| 2   | Answer _Look for covers_                    | Covers, backgrounds and logos appear one after the other, and you are not asked again | 🧪 The question is new. Covers ✅           |
| 3   | Select a game and wait a moment             | You hear its music, if it has any, and your console's own sounds when you move        | ✅ Music. 🧪 The sounds                     |
| 4   | Press **✕** on a game                       | The app closes, the console's home screen shows for a moment, the game opens          | ✅                                          |
| 5   | Close that game and open the app again      | It is still on the same game                                                          | 🧪                                          |
| 6   | Press **△**, then _View_, and try each one  | Holding Left or Right stays smooth                                                    | ✅ Showcase, Bookshelf, Disc. 🧪 The others |
| 7   | Press **□**, then go back and press **R2**  | The page of the game with its trophies, then its picture on the whole screen          | 🧪                                          |
| 8   | **Options → Console**, and pick another one | The game gets that console's box and moves to its tab. _Undo my changes_ puts it back | 🧪                                          |
| 9   | **Options → Show files**                    | You see the folder of the game. Nothing in it can be changed                          | ✅                                          |

**Only when all of that works,** try it [as your home screen](#use-it-as-your-home-screen):

|     | Try this                                                                   | This should happen                              | So far                            |
| --- | -------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------- |
| 10  | Switch on _Use as home screen_ in Settings, start a game and close it      | The app is back two or three seconds later      | ✅                                |
| 11  | Hold the PS button in the app, then wait                                   | The app is back about five seconds later        | ⚠️ Changed since, not tried again |
| 12  | Add `home.elf` to your autoload list, restart the console and jailbreak it | The app opens by itself about ten seconds later | 🧪                                |

**Leave rest mode out for now:** close the app before you use it.

## 5. Tell me what happened

It helps to hear what works too. [Open an issue](https://github.com/reinkaoss/Kura-Launcher/issues/new) and copy this into it:

```text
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
- _Use as home screen_: `/data/ps5-theme/home.log`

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
1. **Turn on _Use as home screen_** in Settings. The app then comes back when you close a game, and when you hold the PS button
   in it. This works until you restart the console.
2. **To have it after every jailbreak too,** download [`home.elf`](native/shelf/launcher/home.elf) and add it as the **last**
   entry of your autoload list, after kstuff, ShadowMountPlus and websrv.
   - **With an `autoload.txt`:** copy it to the `ps5_autoloader` folder and put `home.elf` on the last line.
   - **In Payload Manager:** import it, add it last on the Autoload tab, and save. Turn off its auto browser open too, or this
     app opens only once you close the browser.

**Good to know**
- **To stay on the console's own home screen,** close this app, or hold the PS button again within six seconds after it has
  come back.
- **A paused game is never closed.** While a game or another app is open, nothing happens. That includes the app you used for the
  jailbreak: close it first.
- **After an update,** switch it off and on once, and replace `home.elf` where you put it.
- **To turn it off,** use the same switch. It stays off after a restart too.

More about [how it works and what can still go wrong](docs/guide.md#how-use-as-home-screen-works).

## Something is wrong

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

|                                                                                                                                |                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![The page of a game, with its story, play time and a table of its trophies](docs/screenshots/details.jpg)<br>**Game details** | ![Choosing Nintendo 64 for a game that was detected as PS4: the case is now an N64 box](docs/screenshots/console.jpg)<br>**Pick the right console** |
| ![Covers in rows of seven](docs/screenshots/gallery.jpg)<br>**Gallery view**                                                   | ![Games in a list, with the selected cover beside it](docs/screenshots/list.jpg)<br>**List view**                                                   |
| ![The list of views, with the one in focus shown beside it](docs/screenshots/view.jpg)<br>**Choose a view**                    | ![The page to rename, move and hide tabs](docs/screenshots/tabs.jpg)<br>**Customise tabs**                                                          |
| ![The settings page](docs/screenshots/settings.jpg)<br>**Settings**                                                            | ![The picture of a game on the whole screen, and how long it was played](docs/screenshots/cinema.jpg)<br>**Cinema**                                 |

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
1. If you used _Use as home screen_: switch it off, take `home.elf` out of your autoload list, and delete `/data/ps5-theme`.
2. Close the app.
3. Delete the folder `/data/homebrew/PPSA91671` by FTP.
4. Delete its tile on the console.
5. What it saved is in `/user/download/PPSA91671/download0.dat`: settings, your changes, play times and artwork, and your
   SteamGridDB key in plain text. If that file is still there, delete it too.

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
