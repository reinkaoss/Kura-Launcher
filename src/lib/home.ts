import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from '@/components/ui/toast'
import { useSettings } from './library'
import { heldAtStart, useStarting } from './safe-start'
import type { Settings } from './settings'

/** `on` is what an older version of this app may have started: it does not mind the PS button. */
type Mode = 'off' | 'on' | 'stay'

/** `again` is whether the app turns it on again by itself after a restart: see `asLeft`. */
const ON = (again: boolean) => ({
  title: 'This app is your home screen now',
  description: `It comes back after a game and after the PS button.${
    again ? ' After a restart of the console, open it once and it is on again.' : ''
  }`,
  duration: 8000,
})

/** What went wrong, by the codes of `native/shelf/src/home.rs`. */
const WHY: Record<string, { title?: string; description: string }> = {
  ENOLOADER: { description: 'No payload loader (port 9021) is running.' },
  ESAVE: { description: 'Your choice could not be saved, so nothing has changed.' },
  EKEEP: {
    title: 'It is off now',
    description:
      'That could not be saved on the console. If home.elf is in an autoload list, take it out to keep it off.',
  },
}

/** Said once when the switch was left on and the app did not get its program to run again. */
const NOT_YET = { title: '“Use as home screen” is not on yet', duration: 8000 }

/** What runs there, or nothing when something is there that does not say what. */
async function asked(): Promise<Mode | undefined> {
  try {
    return (await native.custom.home.state()).mode
  } catch {
    return undefined
  }
}

// One that does not say what it does: off is then what to ask for.
const now = async () => (await asked()) ?? 'stay'

/** How the switch is left by that, which is what is saved. */
const left = (mode: Mode) => (mode === 'off' ? 'off' : 'stay')

/** The shelf comes first. */
const RENEW_AFTER_MS = 4000

/** How long a game waits for the program at most. It is started without it then, as it was before. */
const BEFORE_A_GAME_MS = 5000

// Each is done once each time the app is started: an older program is looked for, and the switch
// is made what it was left at.
let renewing: Promise<void> | undefined
let settled = false
/** While the program is being started again, for whoever shows the switch meanwhile. */
let settling: Promise<void> | undefined

type Saving = (patch: Partial<Settings>) => Promise<boolean>

/** An older program makes way for the one of this app. Not in a safe start: see `asLeft`. */
async function renew(ownTitleId: string): Promise<void> {
  if (await heldAtStart()) return
  try {
    const { renewed } = await native.custom.home.renew({ ownTitleId })
    if (renewed) console.info('home: an older program was replaced')
  } catch (e) {
    console.warn('home: an older program may still run', e)
  }
}

/**
 * After an update the program from before still runs, and an autoload list may hold an older one.
 * It makes way for the one of this app. After a restart of the console none runs: then the one of
 * this app is sent again if the switch was left on, see `asLeft`. Where nobody switched it on,
 * none is sent.
 *
 * Returns what to wait for before a game is started. One that is started sooner than all this
 * would run without the program, and this app would not come back after it. Never rejects.
 */
export function useNewestHome(ready: boolean): () => Promise<void> {
  const { platform, titleId } = useAppInfo()
  const starting = useStarting()
  const { update, read } = useSettings()
  useEffect(() => {
    if (platform !== 'ps5' || !ready || starting || (renewing && settled)) return
    let here = true
    const timer = setTimeout(async () => {
      renewing ??= renew(titleId)
      // A game may be starting by now, which is sent to the same loader, or the marker of a
      // start is there again: then it waits until that is over.
      await settle(titleId, read, update, () => here)
    }, RENEW_AFTER_MS)
    return () => {
      here = false
      clearTimeout(timer)
    }
  }, [platform, titleId, ready, starting, update, read])

  return useCallback(async () => {
    if (platform !== 'ps5') return
    const seen = settle(titleId, read, update, () => true).catch(() => {})
    await Promise.race([seen, new Promise((late) => setTimeout(late, BEFORE_A_GAME_MS))])
  }, [platform, titleId, update, read])
}

/**
 * Makes the switch what it was left at, once each time the app is started, for whoever asks
 * first: the shelf, the page with the switch when that is opened sooner, or a game that is
 * started sooner. `still` is asked before anything is sent or saved: when it says no, that is
 * left to the next one who asks. Resolves when it is over.
 */
async function settle(
  ownTitleId: string,
  read: () => Promise<Settings>,
  update: Saving,
  still: () => boolean,
): Promise<void> {
  // An older one that is being replaced has left before the new one listens. Asked in between,
  // the console would say that none runs, and a second one would be sent beside it.
  await renewing
  if (!settled) {
    // What runs is asked now, as an older one may just have been replaced. And before anything
    // is saved, the settings must have been read.
    const runs = await asked()
    const saved = await read().catch(() => undefined)
    if (!settled) {
      if (!still()) return
      settled = true
      if (runs && saved) {
        settling = asLeft(runs, saved, ownTitleId, update).finally(() => {
          settling = undefined
        })
      }
    }
  }
  await settling
}

/**
 * The program ends with the console, and the switch is to stay as it was left. Where it was left
 * on and none runs, the app starts it again by itself. Not while “Start games from this app” is
 * off, which promises that nothing is sent to the payload loader, and not in a safe start (L2
 * held while the app opens), which is the way in when something stops the console: then the
 * switch is the way.
 *
 * One that runs in the way of the switch (`stay`) while nothing is saved is from before this was
 * saved, and is saved as left on. A saved “off” is never written over, and one that only an
 * autoload list has started (`on`) is not the switch: or taking it off that list again would
 * leave the app starting it.
 */
async function asLeft(
  runs: Mode,
  saved: Settings,
  ownTitleId: string,
  update: Saving,
): Promise<void> {
  if (runs !== 'off') {
    if (runs === 'stay' && saved.homeMode === undefined) await update({ homeMode: 'stay' })
    return
  }
  // Nobody left it on, so none is sent.
  if (saved.homeMode !== 'stay') return
  if (await heldAtStart()) return
  if (!saved.launching) {
    toast({
      ...NOT_YET,
      description:
        'While “Start games from this app” is off, this app does not turn it on by itself. Use the switch in Settings.',
    })
    return
  }
  try {
    await native.custom.home.set({ mode: 'stay', ownTitleId })
    console.info('home: it is on again, as it was left')
  } catch (e) {
    // It stays saved as it was left: the next time the app is opened, that is tried once more.
    console.warn('home: it is not on again', e)
    toast({
      ...NOT_YET,
      description:
        WHY[(e as { code?: string }).code ?? '']?.description ??
        'The program did not answer. Use the switch in Settings, or restart the console.',
      variant: 'destructive',
    })
  }
}

/**
 * The program that opens this app after the jailbreak and after a game, and brings it back after
 * the PS button. `on` is whether it runs now; `known` is false until the console has said so.
 * How the switch was left is saved, so that it is so again after a restart of the console.
 */
export function useHome() {
  const { platform, titleId } = useAppInfo()
  const onConsole = platform === 'ps5'
  const starting = useStarting()
  const { settings, update, read } = useSettings()
  const [mode, setMode] = useState<Mode>()
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (!onConsole) return
    let here = true
    void now().then((is) => here && setMode(is))
    return () => {
      here = false
    }
  }, [onConsole])

  // Left on, and this page is opened before the shelf has had the program started again: the
  // switch waits for that, so that it shows how it was left.
  const leftOn = onConsole && !starting && !busy && mode === 'off' && settings.homeMode === 'stay'
  useEffect(() => {
    if (!leftOn || (settled && !settling)) return
    let here = true
    setWaiting(true)
    void settle(titleId, read, update, () => here)
      .then(now)
      .then((is) => {
        if (!here) return
        setMode(is)
        setWaiting(false)
      })
    return () => {
      here = false
      setWaiting(false)
    }
  }, [leftOn, titleId, read, update])

  const flip = async () => {
    if (busy || waiting || mode === undefined) return
    setBusy(true)
    // A press settles it for this start of the app: nothing is sent by itself beside it.
    settled = true
    const wanted = mode === 'off' ? 'stay' : 'off'
    /** What was saved before this press. */
    const before = settings.homeMode
    let kept = before
    /** How a press has left it is saved. */
    const keep = (as: Settings['homeMode']) => {
      if (kept === as) return
      kept = as
      void update({ homeMode: as })
    }
    // Off is saved first, every time: also where the page holds it as saved already, which it
    // may not be. Saved only afterwards, and not saved then, the app would start the program
    // again the next time it is opened. Not saved now, nothing is switched: that has been said
    // on screen, and the switch stays on.
    if (wanted === 'off') {
      if (!(await update({ homeMode: 'off' }))) {
        // Taken back out of what the app holds, or the next save of anything would write it
        // while the program still runs.
        if (before !== 'off') void update({ homeMode: before })
        return setBusy(false)
      }
      kept = 'off'
    }
    try {
      const is = (await native.custom.home.set({ mode: wanted, ownTitleId: titleId })).mode
      setMode(is)
      toast(is === 'off' ? 'This app no longer comes back by itself.' : ON(settings.launching))
      keep(left(is))
    } catch (e) {
      console.error('home:', e)
      toast({
        title: `It could not be turned ${wanted === 'off' ? 'off' : 'on'}`,
        description: 'The program did not answer. Try again, or restart the console.',
        ...WHY[(e as { code?: string }).code ?? ''],
        variant: 'destructive',
      })
      // It may have been switched all the same, and that is saved. One that could not be
      // turned on is left off: the app does not go on trying by itself what was given up by
      // hand. And one that could not be turned off is saved as it was before the press: a
      // saved off stays, and one that only an autoload list started is not taken for the switch.
      const is = await asked()
      setMode(is ?? 'stay')
      if (is === 'off') keep('off')
      else if (is) keep(wanted === 'off' ? before : 'stay')
    }
    setBusy(false)
  }
  return {
    on: mode !== undefined && mode !== 'off',
    known: mode !== undefined,
    busy: busy || waiting,
    flip,
  }
}
