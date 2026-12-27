import { type NativeHandle, Text, useAppInfo, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Appearance } from '@/components/shelf/appearance'
import { BASIC, Controls } from '@/components/shelf/controls'
import { askText } from '@/components/shelf/keyboard'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { useOnline, useSettings } from '@/lib/library'
import type { Settings } from '@/lib/settings'

export const Route = createFileRoute('/settings')({ component: SettingsPage })

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

interface ToggleRow {
  key: NonNullable<Toggle>
  title: string
  description: string
  /** What the switch shows, when that is not simply what is saved. */
  on?: boolean
  /** Pressing it would change nothing now. */
  disabled?: boolean
}

const TOGGLES: ToggleRow[] = [
  {
    key: 'cases3d',
    title: '3D cases',
    description: 'Turn off for a flat shelf, which is lighter on the console.',
  },
  {
    key: 'reducedMotion',
    title: 'Reduce motion',
    description: 'On the 3D shelf, cases do not glide to their place. Cinema opens without a fade.',
  },
  {
    key: 'lightBar',
    title: 'Controller light',
    description: 'On the 3D shelf, the light bar takes the colour of the selected game.',
  },
  {
    key: 'launching',
    title: 'Start games from this app',
    description:
      'This app closes and the game opens, with the help of your payload loader or websrv.',
  },
  {
    key: 'showCollection',
    title: 'Show games that are not installed',
    description: 'Also shows the games you own that are not on this console.',
  },
  {
    key: 'showHidden',
    title: 'Show hidden games',
    description: 'To put one back for good, press Options on it.',
  },
]

/** The row that takes the focus: after Back from another page, the one that led there. */
let returnTo = 'appearance'

function SettingsPage() {
  const [first] = useState(returnTo)
  useEffect(() => {
    returnTo = 'appearance'
  }, [])
  const [appearance, show] = useState(false)
  const anchor = useRef<NativeHandle>(null)
  const router = useRouter()
  const { settings, update } = useSettings()
  const online = useOnline()
  const preview = useAppInfo().platform !== 'ps5'

  const askKey = async () => {
    const typed = await askText({
      title: 'SteamGridDB key (leave empty to remove it)',
      initial: settings.steamGridDbKey,
      maxLength: 100,
    })
    if (typed === null) return
    const key = typed.trim()
    if (key === settings.steamGridDbKey) return
    if (!(await update({ steamGridDbKey: key }))) return
    toast(key ? 'Your SteamGridDB key is saved.' : 'Your SteamGridDB key is removed.')
  }

  const toggle = ({ key, title, description, on = settings[key], disabled }: ToggleRow) => ({
    key,
    title,
    description,
    disabled,
    onPress: () => update({ [key]: !on }),
    trailing: <Switch focusable={false} checked={on} className="min-h-0 px-0" />,
  })

  return (
    <View className="flex-1 gap-5 px-[96px] pb-[30px] pt-[48px]">
      <Text className="px-6 text-3xl font-light text-ps-text">Settings</Text>
      {appearance ? <Appearance close={() => show(false)} anchor={anchor} /> : null}
      <SettingsList
        items={[
          {
            key: 'appearance',
            title: 'Appearance',
            description: 'Presets, Cinema, and what the home screen shows.',
            ref: anchor,
            onPress: () => show(true),
          },
          {
            key: 'tab-names',
            title: 'Customise tabs',
            description: 'Rename, move or hide tabs, and choose how each one shows its games.',
            onPress: () => {
              returnTo = 'tab-names'
              void router.navigate({ to: '/tabs' })
            },
          },
          toggle({
            key: 'onlineArt',
            title: 'Look for artwork online',
            description: preview
              ? 'Always on in this preview, which also asks the PlayStation Store.'
              : 'Finds covers, backgrounds, logos and descriptions. PlayStation is never contacted.',
            on: online,
            disabled: preview,
          }),
          {
            key: 'cover-key',
            title: 'SteamGridDB key',
            description: `With a free key of your own, more covers, backgrounds and logos are found${
              online ? '.' : ', once “Look for artwork online” is on.'
            }`,
            onPress: askKey,
            trailing: ({ focused }: { focused: boolean }) => (
              <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>
                {settings.steamGridDbKey ? 'Saved' : 'Not set'}
              </Text>
            ),
          },
          ...TOGGLES.map((row) =>
            // Only the 3D shelf sets the light.
            toggle({ ...row, disabled: row.key === 'lightBar' && !settings.cases3d }),
          ),
        ].map((item) => ({
          ...item,
          autoFocus: item.key === first,
          // All of them fit on the page, so that none is ever cut in half.
          className: 'h-[82px] min-h-0 py-0',
        }))}
      />
      <View className="flex-row justify-end">
        <Controls items={BASIC} />
      </View>
    </View>
  )
}
