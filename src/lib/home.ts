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
          'That takes about five seconds. To stay on the console’s home screen, press it again soon after, or close this app.',
        duration: 8000,
      },
    },
  }

/** What went wrong, by the codes of `native/shelf/src/home.rs`. */
const WHY: Record<string, { title?: string; description: string }> = {
  ENOLOADER: { description: 'No payload loader (port 9021) is running.' },
  ESAVE: { description: 'That could not be saved, so nothing has changed.' },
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
    const wanted = MODES[mode].next
    try {
      const is = (await native.custom.home.set({ mode: wanted, ownTitleId: titleId })).mode
      setMode(is)
      toast(MODES[is].said)
    } catch (e) {
      console.error('home:', e)
      toast({
        title: wanted === 'off' ? 'It could not be turned off' : 'It could not be turned on',
        description: 'The program did not answer. Try again, or restart the console.',
        ...WHY[(e as { code?: string }).code ?? ''],
        variant: 'destructive',
      })
      // It may have been switched all the same.
      setMode(await now())
    }
    setBusy(false)
  }
  return { mode: mode ?? 'off', known: mode !== undefined, busy, next }
}
