import { useCallback } from 'react'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/lib/library'
import type { Unsafe } from '@/lib/safe-start'

/**
 * What to do when the last start never ended, or L2 is held: everything that runs native code
 * is switched off, as nobody can say which of it was to blame.
 */
export function useUnsafe(): (why: Unsafe) => void {
  const { update } = useSettings()
  return useCallback(
    (why) => {
      void update({ cases3d: false, effects: false, music: false })
      toast({
        title: '3D cases and sounds are turned off',
        description:
          why === 'held'
            ? 'You held L2 while this app opened. You can turn them on again in Settings.'
            : 'This app closed while starting them last time. If you closed it yourself, turn them on again in Settings.',
        duration: 10000,
      })
    },
    [update],
  )
}
