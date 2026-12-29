import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import { toast } from '@/components/ui/toast'

type Mode = 'off' | 'on' | 'stay'

/** What it does, in the order in which that is stepped through. */
export const MODES: Record<Mode, { name: string; next: Mode; said: Parameters<typeof toast>[0] }> =
  {
    off: { name: 'Off', next: 'on', said: 'This app no longer opens by itself.' },
    on: {
      name: 'After a game',
      next: 'stay',
      said: {
        title: 'This app comes back when you close a game',
        description:
          'To open it after each jailbreak too, add home.elf to your autoload list. The README says how.',
        duration: 8000,
      },
    },
    stay: {
      name: 'After a game or the PS button',
      next: 'off',
      said: {
        title: 'This app comes back after the PS button too',
        description:
          'Hold the PS button for the console’s home screen, and it returns after about five seconds. To stay there, do that again soon after, or close this app.',
        duration: 8000,
      },
    },
  }

/** What is still true when it could not be switched to that. */
const STILL: Record<Mode, string> = {
  off: 'It could not be turned off',
  on: 'It could not be turned on',
  stay: 'It still opens only after a game',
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

/**
 * The program that opens this app after the jailbreak and after a game, and brings it back after
 * the PS button. `mode` is what it does now; `known` is false until the console has said so.
 */
export function useHome() {
  const { platform, titleId } = useAppInfo()
  const onConsole = platform === 'ps5'
  const [mode, setMode] = useState<Mode>()
  const [busy, setBusy] = useState(false)
  /** That did not work, and must not be in the way to off, which always does. */
  const [refused, setRefused] = useState(false)
  useEffect(() => {
    if (!onConsole) return
    let here = true
    void now().then((is) => here && setMode(is))
    return () => {
      here = false
    }
  }, [onConsole])

  const next = async () => {
    if (busy || mode === undefined) return
    setBusy(true)
    const wanted = refused && mode === 'on' ? 'off' : MODES[mode].next
    try {
      const is = (await native.custom.home.set({ mode: wanted, ownTitleId: titleId })).mode
      setMode(is)
      setRefused(false)
      toast(MODES[is].said)
    } catch (e) {
      console.error('home:', e)
      toast({
        title: STILL[wanted],
        description: 'The program did not answer. Try again, or restart the console.',
        ...WHY[(e as { code?: string }).code ?? ''],
        variant: 'destructive',
      })
      // It may have been switched all the same.
      setMode(await now())
      setRefused(wanted === 'stay')
    }
    setBusy(false)
  }
  return { mode: mode ?? 'off', known: mode !== undefined, busy, next }
}
