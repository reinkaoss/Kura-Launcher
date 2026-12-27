import * as native from '@prosperokit/native/client'
import { Text, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { Hint } from '@prosperokit/ui/primitives'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/lib/library'
import type { Settings } from '@/lib/settings'

export const Route = createFileRoute('/settings')({ component: SettingsPage })

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

const TOGGLES: { key: NonNullable<Toggle>; title: string; description: string }[] = [
  {
    key: 'cases3d',
    title: '3D cases',
    description: 'Turn off to use a flat shelf without the 3D renderer.',
  },
  {
    key: 'reducedMotion',
    title: 'Reduce motion',
    description: 'Cases move straight to their place',
  },
  {
    key: 'lightBar',
    title: 'Controller light',
    description: 'The light bar takes the colour of the game in focus',
  },
  {
    key: 'launching',
    title: 'Start games from the shelf',
    description: 'Launch games through your payload loader or websrv after this app closes.',
  },
  {
    key: 'onlineArt',
    title: 'Look for artwork online',
    description:
      'Covers, logos and descriptions from GitHub, Steam, Nintendo and Wikipedia. Never from PlayStation.',
  },
  {
    key: 'showCollection',
    title: 'Show games that are not installed',
    description: 'The rest of your collection, from games.json',
  },
  {
    key: 'showApps',
    title: 'Show PlayStation apps',
    description: 'The Store, Game Library, Settings and the rest, after your games',
  },
  {
    key: 'showHidden',
    title: 'Show hidden games',
    description: 'To put one back, press Options on it',
  },
]

function SettingsPage() {
  const router = useRouter()
  const { settings, update } = useSettings()
  const stats = useQuery({
    queryKey: ['stats'],
    queryFn: () => native.custom.shelf.stats(),
    staleTime: 0,
  }).data

  const askKey = async () => {
    try {
      const key = await native.ime.open({
        title: 'SteamGridDB key (leave empty to remove it)',
        maxLength: 100,
      })
      if (key !== null) update({ steamGridDbKey: key.trim() })
    } catch (e) {
      toast({
        title: 'No keyboard',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      })
    }
  }

  return (
    <View className="flex-1 gap-8 px-[96px] py-[56px]">
      <View className="gap-2 px-6">
        <Text className="text-3xl font-light text-ps-text">Settings</Text>
      </View>
      <SettingsList
        items={[
          ...TOGGLES.map(({ key, title, description }, i) => ({
            key,
            title,
            description,
            autoFocus: i === 0,
            onPress: () => update({ [key]: !settings[key] }),
            trailing: <Switch focusable={false} checked={settings[key]} />,
          })),
          {
            key: 'tab-names',
            title: 'Customise tabs',
            description:
              'Rename, reorder or hide tabs and choose how each one displays your games.',
            onPress: () => router.navigate({ to: '/tabs' }),
          },
          {
            key: 'cover-key',
            title: 'SteamGridDB key',
            description: 'Your own key, to search for covers. It stays on this console.',
            onPress: askKey,
            trailing: ({ focused }) => (
              <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>
                {settings.steamGridDbKey ? 'Saved' : 'Not set'}
              </Text>
            ),
          },
        ]}
        footer={
          stats?.ms ? (
            <Text testID="stats" className="px-6 pt-6 text-sm text-ps-text-muted">
              {`Shelf: ${stats.ms.toFixed(1)} ms a frame on ${stats.threads} threads`}
            </Text>
          ) : null
        }
      />
      <View className="flex-row justify-end">
        <Hint />
      </View>
    </View>
  )
}
