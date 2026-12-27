import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { fetchProfile, readProfile } from '@/server/profile'
import { useSettings } from './library'
import { FALLBACK_NAME, type Profile } from './profile'
import { useStarting } from './safe-start'

const PROFILE = ['profile']

/** The shelf comes first: the console answers one question at a time. */
const REFRESH_AFTER_MS = 4000

// The console is asked who is signed in once each time the app is started.
let asked = false

// Drawn for this project. Another picture in the folder is another avatar to choose.
const drawings = import.meta.glob<string>('../avatars/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
})

/** The avatars that come with the app. `id` is what the settings remember. */
export const AVATARS = Object.entries(drawings).map(([path, picture]) => {
  const id = path.replace(/^.*\/|\.png$/g, '')
  return { id, name: id.charAt(0).toUpperCase() + id.slice(1), picture }
})

/** Whoever is signed in on the console, whatever is chosen in the settings. */
export function useConsoleProfile(): { profile: Profile | null; ready: boolean } {
  const client = useQueryClient()
  const { data, isFetched } = useQuery({ queryKey: PROFILE, queryFn: () => readProfile() })
  const { platform } = useAppInfo()
  const starting = useStarting()
  useEffect(() => {
    if (platform !== 'ps5' || asked || starting) return
    const timer = setTimeout(async () => {
      if (asked) return
      asked = true
      try {
        const { id } = await native.custom.shelf.user().catch(() => ({ id: null }))
        client.setQueryData(PROFILE, await fetchProfile({ data: { user: id } }))
      } catch (e) {
        console.warn('profile: not read', e)
      }
    }, REFRESH_AFTER_MS)
    return () => clearTimeout(timer)
  }, [platform, client, starting])
  return { profile: data ?? null, ready: isFetched }
}

/**
 * The name and the picture to show: your own from the settings, or else the
 * console's. The name is empty for the moment it takes to read them, so that
 * the wrong one never flashes by.
 */
export function useProfile(): Profile {
  const { settings, ready } = useSettings()
  const own = useConsoleProfile()
  if (!ready || !own.ready) return { name: '' }
  return {
    name: settings.profileName || own.profile?.name || FALLBACK_NAME,
    avatar: AVATARS.find(({ id }) => id === settings.avatar)?.picture ?? own.profile?.avatar,
  }
}
