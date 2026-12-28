import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useEffect, useState } from 'react'
import { toast } from '@/components/ui/toast'

/** What went wrong, by the codes of `native/shelf/src/home.rs`. */
const WHY: Record<string, { title?: string; description: string }> = {
  ENOLOADER: { description: 'No payload loader (port 9021) is running.' },
  EKEEP: {
    title: 'It is off until you restart the console',
    description: 'That could not be saved. Remove home.elf from your autoload list to keep it off.',
  },
}

const isOn = () =>
  native.custom.home.state().then(
    ({ on }) => on,
    // Something is there, but does not say what. Off is then what to ask for.
    () => true,
  )

/**
 * The program that opens this app after the jailbreak and after a game. `on` is whether it runs
 * now; undefined until the console has said so.
 */
export function useHome() {
  const { platform, titleId } = useAppInfo()
  const onConsole = platform === 'ps5'
  const [on, setOn] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!onConsole) return
    let here = true
    void isOn().then((now) => here && setOn(now))
    return () => {
      here = false
    }
  }, [onConsole])

  const flip = async () => {
    if (busy || on === undefined) return
    setBusy(true)
    try {
      const now = await native.custom.home.set({ on: !on, ownTitleId: titleId })
      setOn(now.on)
      toast(
        now.on
          ? {
              title: 'This app comes back when you close a game',
              description:
                'To open it after each jailbreak too, add home.elf to your autoload list. The README says how.',
              duration: 8000,
            }
          : 'This app no longer opens by itself.',
      )
    } catch (e) {
      console.error('home:', e)
      toast({
        title: on ? 'It could not be turned off' : 'It could not be turned on',
        description: 'The program did not answer. Try again, or restart the console.',
        ...WHY[(e as { code?: string }).code ?? ''],
        variant: 'destructive',
      })
      // It may have been switched all the same.
      setOn(await isOn())
    }
    setBusy(false)
  }
  return { on: on ?? false, known: on !== undefined, busy, flip }
}
