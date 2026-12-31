# Guide to Kura Launcher

Everything in more detail. New here? Begin with the [README](../README.md).

## A game under the wrong console

Press **Options → Console** and pick the right one. The game moves to that console's tab, gets that console's box,
and still starts with ✕. _Undo my changes_ puts back what was detected.

With online look-ups on, most of Nintendo's own games are recognised without that. If a game has a Switch remake
and an older original, the remake is chosen. What you choose yourself always wins.

## Covers, backgrounds and logos

The app asks once, the first time it lists your games, whether to look for covers online. You can change your answer with
**Settings → Look for artwork online**. While it is on, each game is looked up once, and what is found is kept on the
console. While it is off, a game shows the icon from its tile, or a case with its title printed on it.
- **Covers:** scans of printed boxes first, then libretro, Steam and Nintendo's site.
- **Backgrounds and logos:** the background of an installed game is the one of your console's own home screen, if websrv
  or Kraken Mount can hand it out. For the rest: SteamGridDB if you enter your own free key in Settings, then Nintendo's site,
  Steam, libretro and Wikimedia Commons.
- **Descriptions:** a set that comes with the app, then Nintendo's site, Steam and Wikipedia.
- **A newer version:** while it is on, the app also asks GitHub which release of Kura Launcher is the newest, once each
  time it is started and only when you open Settings. If there is a later one, Settings says so at the top right. Nothing
  is downloaded or installed: you copy the new folder to the console as you did the first one.

**To choose a cover yourself,** press **Options → Cover**. A cover that you chose is never replaced.

**Privacy:** the titles of your games are sent to those sites to search for them. PlayStation's own sites are never
contacted from a console.

## Views, tabs and collections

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

## The menu at the bottom

![Home, Continue playing, Search, Messages, Cinema, Customise tabs, online artwork, Settings, profile, and close](screenshots/row.jpg)

Press ○ or the touchpad. From left to right: Home, Continue playing, Search, Messages (the last three things the app told
you), Cinema, Customise tabs, online artwork, Settings, profile, and close this app. A red dot at _Menu_ means that there is a
new message. The PS button still opens the console's own Control Centre.

The controller's light takes the colour of the selected game on the 3D shelf. Switch that off in Settings if you like.

## Sounds and music

Moving, selecting and going back sound as they do on your console, and a game that has music on the home screen plays it
here too, a moment after you select it. Both are read from your own console through websrv each time the app opens, and none
of them are in this repository. Without websrv the app is silent. _Sounds_ in Settings switches either of them off, or both.

## Show files

**Options → Show files** opens a read-only listing of the folder that a game is in, as ShadowMountPlus reports it. Press ✕ to
open a folder or to see the size and date of a file, and ○ to go up or close. No file is opened or changed. Installed games
may need websrv.

## Extra details and screenshots of a game

Optional: `game-details.json` can give a game a `genre`, a `release` date and up to three `screenshots`, which are file names
in the `screenshots` folder beside it. It goes where the app keeps your settings, `/user/download/PPSA91671`, and not into
`/data/homebrew/PPSA91671`. Nobody has tried yet to put it there by FTP.

## How _Use as home screen_ works

How to switch it on is in the [README](../README.md#use-it-as-your-home-screen).
- The switch starts a small program that looks about once a second at what is open. Holding the PS button always leads to the
  console's own home screen: to change that, Sony's software would have to be patched, and this app never does that. The
  program notices it instead, and about three seconds later it asks the home screen for this app, as its tile there does. The
  app comes back as you left it. A short press only opens the Control Centre and does not count.
- **After a restart of the console** that program is gone, like everything else the jailbreak had started. What you chose
  is saved: if it was on, the app starts the program again about ten seconds after the shelf is there, longer when the
  games take long to appear, or at once when you start a game or open Settings before that. Until then the switch reads
  off. Not in a safe start (L2 held while the app opens): the app sends nothing by itself then, and the switch is the way.
- **If it cannot be started again,** the app says why, and tries once more the next time you open it. If you then press the
  switch and it still cannot be turned on, it is left off, and the app stops trying by itself.
- **While _Start games from this app_ is switched off,** the app does not start that program again by itself. It tells you that
  the switch is not on yet, and you can turn it on by hand.
- **After a game** it asks for this app once nothing has changed for two seconds, so the app is back a few seconds after
  the game has gone. It waits ten when anything looks like a game that is just starting. A busy console is asked again each
  second, but only once while a game may be starting.
- **Starting another game right after one?** It waits when it sees another one coming. A game that you start from the
  console's home screen just before this app comes back can still collide with it: this app may be in front of it until the
  game has started.
- **Starting a game from the console's own home screen while this app is open?** Close this app first if the game is mounted
  from an image (`.exfat`, `.ffpkg`). The console then changes from one mounted app to another by itself, and
  [that has frozen consoles](https://github.com/drakmor/ShadowMountPlus/issues/184).
- It does not come back once a game or another app is in front, when someone else has taken over, or when the console goes to
  rest mode. When anything is unclear, you stay where you are. The console's own settings count as the home screen here.
- If this app closes within ten seconds, twice in a row, it is not opened again until you open it yourself.
- While it is on, it writes down what it saw in `/data/ps5-theme/home.log`: times, the title IDs of open games, and why it
  did or did not come back. After 500 lines it begins anew, and after a restart of the console the one before it is kept as
  `home.old.log`.
  Both stay on your console.
- If it still opens while the switch shows off, switch it on and off again once, or take `home.elf` out of your autoload list.

## Opening by itself after the jailbreak

> [!WARNING]
> **Nobody has tried this on a console yet.** It adds a program to the list that your jailbreak starts, and that is the
> moment at which a console is most easily upset. Everything else works without it: you open the app once after the
> jailbreak.

The small program of _Use as home screen_ can also be started by your autoload list instead of by the app. It then opens
the app by itself when the list is done.

Switch on _Use as home screen_ in Settings first, and leave it on: the program does what that switch was left at. If you
switched it off, it ends at once. If you never used the switch, it opens the app but does not bring it back after the PS
button.

Download [`home.elf`](../native/shelf/launcher/home.elf) and make it the **last** entry of your autoload list, after kstuff
and ShadowMountPlus.

**In Payload Manager,** on the console or in a browser on your PC (port 8084 of your console):
1. Import `home.elf`.
2. On the Autoload tab, add it as the last entry, and save. Leave everything else in the list as it is.
3. When the list is done, close the page of Payload Manager: this app waits for that. Its setting _Go Home After Autoload_
   closes that page for you, but has not been tried with this app.
4. If you like, shorten the countdown before the list starts. **Do not press the PS button during it:** that can stop the
   whole list, with kstuff and ShadowMountPlus.

**With an `autoload.txt`:** copy `home.elf` to the `ps5_autoloader` folder and put `home.elf` on the last line.

After that, restart the console and jailbreak it as always.
- The console's own home screen still comes first: nothing can open before the jailbreak has run.
- The program waits five seconds in which nothing else opens, and until a page of the browser is closed: an app that is
  opened then stays behind that page. When that takes more than ten seconds, it says so on the screen.
- After an update of this app, import the new `home.elf` too.
- To undo it, take `home.elf` out of the list.

## What guards against a crash

- _3D cases_ and _Sounds_ in Settings switch them off for good.
- Holding **L2 while the app opens** switches both off before any of their code runs. The app then also sends nothing to
  the payload loader by itself: an older program for _Use as home screen_ is not replaced, and none is started again.
- If the app closed before it drew its first shelf, both are off the next time and the app says so. Closing it by hand
  that early looks the same.
- If the shelf stops drawing for a few seconds, the flat shelf takes over.

## The two small payloads

- **To start a game:** when you press ✕, a small helper is sent to your payload loader. It starts the game, brings it to
  the front and ends. For a game that ShadowMountPlus mounts it first waits until this app has closed. It does not touch the
  jailbreak. While the folder `/data/ps5-theme` exists, which _Use as home screen_ makes and which stays after you switch
  that off, it writes down what the console answered in `launch.log` there, otherwise nothing. In that log, `mounted` only
  says that it found no package of the console's own for the game. Switch off _Start games from this app_ in Settings and
  the helper is never sent.
- **Straight to the game:** for a game that is installed on the console or on an external drive, the helper asks while this
  app is still open, and the console changes from this app to the game by itself, with little or nothing of the home screen
  in between. With games that ShadowMountPlus mounts,
  [the same has frozen consoles](https://github.com/drakmor/ShadowMountPlus/issues/184), so those still wait until this app
  has closed and show the home screen for a second. If a game has not come after some seconds, it is started that way too.
- **To come back:** only if you switch on _Use as home screen_. After an update, the app replaces the one that still runs
  with its own newer one, a few seconds after it opens. After a restart of the console it sends it again in the same way,
  as long as the switch was left on, _Start games from this app_ is on and L2 was not held while the app opened. It keeps
  running, also while you play.
  It asks the console what is open, what is in front and whether it is going to sleep, looks through the names of the
  running programs for the browser before it opens this app, and it opens this app or brings it back to the front. It
  never closes anything. To bring the app back it loads one library of the console's home screen, into itself only. In its
  own folder `/data/ps5-theme` it writes `home.txt`, which holds your choice, `home.log` and `home.old.log`.

Like every payload they are started with the loader's kernel access, so they carry the same small risk as any other.

## The old name and icon

The app was called _My Console Ui_ before. Your console goes on showing the old name and icon, because ShadowMountPlus adds
an app only once. To see the new ones, [remove it](../README.md#turn-it-off-or-remove-it) and install it again. **Deleting the
tile also deletes your settings, your changes and your covers.** They are in `/user/download/PPSA91671`. You can copy that
folder to your computer by FTP first, but nobody has tried yet whether putting it back works. It holds your SteamGridDB key in
plain text, so keep the copy to yourself.
