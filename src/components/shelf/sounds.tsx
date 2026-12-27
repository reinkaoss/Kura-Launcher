import { useEffect } from 'react'
import { useSettings } from '@/lib/library'
import { useSafeSound } from '@/lib/safe-start'
import { setSounds } from '@/lib/sounds'
import { useUnsafe } from './safety'

/** Has the sounds of the console play on every page, as far as they are switched on. */
export function Sounds() {
  const { settings, ready } = useSettings()
  const { effects, music } = settings
  const allowed = useSafeSound(ready ? effects || music : undefined, useUnsafe())
  useEffect(() => {
    void setSounds(allowed ? { effects, music } : undefined)
  }, [allowed, effects, music])
  return null
}
