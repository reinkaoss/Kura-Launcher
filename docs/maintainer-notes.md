# Maintainer notes

What the code and the commit history do not say: the rules this project was built under, what has been seen on a real
console, and what was left open at 0.0.1 (31/12/2026). Written for whoever picks the project up next, person or agent.

## Rules

- **It is a UI, and it stays out of the jailbreak's way.** Kura Launcher is a standalone app that is opened after the
  jailbreak. Nothing of it goes into an autoload list by the normal instructions. No patching of, or injecting into, Sony's
  running system processes.
- **On a console, only read**, except for uploading the app to its own folder, `/data/homebrew/PPSA91671`, while the app is
  closed. The payload loader's list, `/data/pldmgr`, `/user/app`, `/user/appmeta`, `/user/download` and `app.db` are only
  written to with the owner's clear yes for that one write.
- **Do not contact a console that may be asleep or recovering.** Connect only after its owner says it is on, look once, and
  leave nothing running against it.
- **Nothing of Sony's or of other companies in the repository:** no official logos, fonts, sounds, firmware files or game
  artwork. Sounds are read from the console at run time. Artwork comes from look-ups, never from files added by hand.
  Pictures in the README show made-up games only.
- **Nothing online unless the user says yes.** Every request to a website goes through `src/server/gate.ts`, which refuses
  while _Look for artwork online_ is off. PlayStation's own sites are never contacted from a console.
- **The owner dislikes extra options.** One switch that does the obvious thing is preferred to a choice of modes.

## Working on the repository

- **Merging:** work on a branch and open a pull request. Merge with local git (`git merge --no-ff`, message
  `Merge pull request N: …`) and a fast-forward push, with the account's GitHub noreply address as author. Do not use
  `gh pr merge`: it once put a personal e-mail address into a public merge commit. Ask the owner before anything reaches
  `main` or a branch is deleted.
- **The release file comes from GitHub's build**, the `ps5-package` artifact of the CI run, never from a local build: a local
  `eboot.bin` carries the paths of the machine it was built on. CI's build is reproducible: two runs on the same sources gave
  the same 41 files byte for byte.
- **A release:** create it as a draft with CI's package attached, put that same package on a console, test, then publish.
  `src/lib/version.ts` holds the version and a test keeps it equal to `package.json`. The `01.000.000` in
  `prosperokit.config.ts` is the console's own number for the package and is something else.
- **Names kept on purpose** after the rename to Kura Launcher (29/12/2026): the title ID `PPSA91671`, the content ID ending
  in `MYCONSOLEUI00000` (made from `contentName` in `prosperokit.config.ts`), and the folder `/data/ps5-theme`. Changing them would lose the settings of everyone who has it
  installed.
- **The two helpers** (`native/shelf/launcher/home.elf` and `launch.elf`) are committed as built files and CI checks that
  they match their C sources. A change to them needs a higher `VERSION` in `home.c` and a new test on a console. They were
  not changed between the last full console test and 0.0.1.
- **Building** needs Docker with the ProsperoKit PS5 builder image (about 3 GB), Rust nightly-2026-10-20, and about 7 GB of
  toolkit cache in `~/.prosperokit`. Check free disk space first: a full disk stopped Docker once in the middle of the work.
- **Reviews paid off.** Each change to the switch and to the version check went to an independent reader and a second one
  who tried to refute the findings. Every round found something real, mostly in the fixes of the round before.
- **Orion Media Center** (`XeN-Made/Orion-Media-Center`) is a similar launcher whose documents record what real consoles
  do. It was used as reading material only.

## Seen on a console

One PS5, firmware 13.60, ShadowMountPlus 1.7 beta 12, helper version 4.

- **Starting a game:** an installed PS4 or PS5 game opens about 3 s after ✕, straight from the app; the console answers the
  request with `0x80940010` and the game comes anyway. A game that ShadowMountPlus mounts from an image has to wait until
  the app has closed, so the home screen shows for about a second.
- **Use as home screen:** the app is back 2 to 4 s after a game is closed and about 3 s after the PS button. Holding the PS
  button for longer, or pressing it again within six seconds, leaves the home screen in front.
- **After a full power-off and jailbreak,** opening the app starts the helper again by itself within about six seconds.
- **websrv** is needed for the backgrounds of some games, for sounds and music, play time and trophies.
- **What cannot go away:** Sony's home screen comes first after a power-off, and shows for 1 to 3 s while the console closes
  a game. Both would need Sony's shell patched, which is ruled out.
- **An app opened while the console's browser shows a page stays behind it** (reported by another project on 12.00). From
  version 2 on the helper waits for that page to be closed. Auto browser open in Payload Manager therefore delays it.
- **A tile registered before the rename keeps its old name.** New pictures can be copied over it by FTP. For the name:
  back up `/user/download/PPSA91671`, press Uninstall on the tile in ShadowMountPlus's page (never Delete source), scan again
  with "Reset attempt counters", and copy the backup back while the app is closed. The owner did this on 31/12/2026 and it
  worked.

## Seen, and not ours as far as the logs show

- **Rest mode is unsettled on that console.** Six rests woke normally; two did not (one of about 15 minutes with nothing
  open, one of about 12 hours with a game open) and the console then reported that it had not been turned off properly.
  The cause is not known. A full power-off avoids it.
- **Error CE-108262-9** is recorded about 50 s before ShadowMountPlus starts on most jailbreaks, before the app is opened.
- **One power-off during the jailbreak's autoload** (31/12/2026), with nothing of this project in the list. Cause not known.

## Never tried on a console

- `home.elf` as the last entry of an autoload list (described in `guide.md`, and decided against as the normal way).
- The note in Settings that a newer release is out. There was no newer release yet.
- The console's own sounds while moving, moving a game to another console's tab, the question about covers at the first
  start, and whether the app is still on the same game when it is opened again after playing.
- `game-details.json` put into `/user/download/PPSA91671` by FTP.
- Other firmware, games started through websrv alone, games on an external drive, disc games.
- The final form of the switch's handling of a failed save (0.0.1 was last tested with the switch going off and on, and the
  return after the PS button).

## Known and left for a later version

Found by reviews, each confirmed by a second reader. None of them is in the normal use of the app.

- A press on _Use as home screen_ before the settings have been read (the first seconds of a slow start) can leave the switch
  unsaved, so it is not on again after a restart. Fix: read what is saved at the top of `flip()` in `src/lib/home.ts`.
- A save of "off" that fails writes twice.
- _Look for artwork online_ switched off and on again while the version question waits its turn: the note about a newer
  release only shows after the app is started again.
- A press on the switch does not wait for an older helper that is being replaced at that moment.
- After a safe start (L2) with _3D cases_ and _Sounds_ already off, the first of them switched on by hand is switched off
  again once, with a message.
- The row shows "One moment…" and not "Saving…" while "off" is being saved.
- The helper's messages on the console still say "open by itself", and the comment at the top of `home.c` still describes
  the autoload list as the normal way. Reword both with the next helper version.
- Left over from the toolkit's template and unused: one sound in `public/sounds/`, twelve sample covers in `src/covers/`,
  and two screenshots in `docs/screenshots/` that no document shows. Removing them changes the build.

## Ideas that were set aside

- **An in-app updater.** 0.0.1 only says that a newer release exists. Downloading and replacing the app's own folder from
  inside the app was not started.
- **Moving backgrounds** (video clips behind a game) live on the branch `feat/moving-backgrounds`. Dropped because the clips
  that can be looked up may contain advertising.
- **Returning to the app while a game is paused.** The return after the PS button was built for the case where only the app
  is open. With a game paused behind it, the app would have to be a media-type app, which the console keeps beside a game.
