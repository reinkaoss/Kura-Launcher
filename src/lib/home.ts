import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import { toast } from '@/components/ui/toast'
import { useStarting } from './safe-start'

/** `on` is what an older version of this app may have started: it does not mind the PS button. */
type Mode = 'off' | 'on' | 'stay'

const ON = {
  title: 'This app is your home screen now',
  description:
    'It comes back after a game and after the PS button. To open it after each jailbreak too, add home.elf to your autoload list. The README says how.',
  duration: 8000,
}

/** What went wrong, by the codes of `native/shelf/src/home.rs`. */
const WHY: Record<string, { title?: string; description: string }> = {
  ENOLOADER: { description: 'No payload loader (port 9021) is running.' },
  ESAVE: { description: 'Your choice could not be saved, so nothing has changed.' },
  EKEEP: {
    title: 'It is off until you restart the console',
    description: 'That could not be saved. Remove home.elf from your autoload list to keep it off.',
  },
}

const now = () =>
  native.custom.home.state().then(
    ({ mode }) => mode,
    // Something is there, but does not say what. Off is then what to ask for.
    () => 'stay' as const,
  )

/** The shelf comes first. */
const RENEW_AFTER_MS = 4000

// Looked at once each time the app is started.
let looked = false

/**
 * After an update the program from before still runs, and an autoload list may hold an older one.
 * It makes way for the one of this app. Where none runs, as nobody switched it on, none is sent.
 */
export function useNewestHome(ready: boolean) {
  const { platform, titleId } = useAppInfo()
  const starting = useStarting()
  useEffect(() => {
    if (platform !== 'ps5' || !ready || starting || looked) return
    const timer = setTimeout(async () => {
      looked = true
      try {
        const { renewed } = await native.custom.home.renew({ ownTitleId: titleId })
        if (renewed) console.info('home: an older program was replaced')
      } catch (e) {
        console.warn('home: an older program may still run', e)
      }
    }, RENEW_AFTER_MS)
    return () => clearTimeout(timer)
  }, [platform, titleId, ready, starting])
}

/**
 * The program that opens this app after the jailbreak and after a game, and brings it back after
 * the PS button. `on` is whether it runs now; `known` is false until the console has said so.
 */
export function useHome() {
  const { platform, titleId } = useAppInfo()
  const onConsole = platform === 'ps5'
  const [mode, setMode] = useState<Mode>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!onConsole) return
    let here = true
    void now().then((is) => here && setMode(is))
    return () => {
      here = false
    }
  }, [onConsole])

  const flip = async () => {
    if (busy || mode === undefined) return
    setBusy(true)
    const wanted = mode === 'off' ? 'stay' : 'off'
    try {
      const is = (await native.custom.home.set({ mode: wanted, ownTitleId: titleId })).mode
      setMode(is)
      toast(is === 'off' ? 'This app no longer opens by itself.' : ON)
    } catch (e) {
      console.error('home:', e)
      toast({
        title: `It could not be turned ${wanted === 'off' ? 'off' : 'on'}`,
        description: 'The program did not answer. Try again, or restart the console.',
        ...WHY[(e as { code?: string }).code ?? ''],
        variant: 'destructive',
      })
      // It may have been switched all the same.
      setMode(await now())
    }
    setBusy(false)
  }
  return { on: mode !== undefined && mode !== 'off', known: mode !== undefined, busy, flip }
}
