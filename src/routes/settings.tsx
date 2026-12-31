import { type NativeHandle, Text, useAppInfo, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { rowTextClass, useOnSelection } from '@prosperokit/ui/primitives'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Appearance } from '@/components/shelf/appearance'
import { BASIC, Controls } from '@/components/shelf/controls'
import { askText } from '@/components/shelf/keyboard'
import { opensAt } from '@/components/shelf/settings-row'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { LISTED } from '@/lib/collection'
import { useHome } from '@/lib/home'
import { useOnline, useSettings } from '@/lib/library'
import { lookLater } from '@/lib/look-ups'
import type { Settings } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { isNewer, VERSION } from '@/lib/version'
import { latestRelease } from '@/server/update'

export const Route = createFileRoute('/settings')({ component: SettingsPage })

/** Asked once each time the app is started, and only while going online is switched on. */
let newest: Promise<string | null> | undefined

/**
 * A later release than this one, if GitHub knows of one. Nothing is downloaded: the page only
 * says so, and the new folder is copied to the console as the first one was.
 *
 * It takes its turn among the artwork look-ups, and the last one: the console runs one server
 * function at a time, so asked beside one of them a change would wait for both to be saved,
 * and asked under the marker of a start that marker would stay for longer.
 */
function useNewerRelease(online: boolean): string | undefined {
  const client = useQueryClient()
  const [newer, setNewer] = useState<string>()
  useEffect(() => {
    if (!online) return
    let here = true
    newest ??= lookLater(client, () => latestRelease()).catch(() => null)
    void newest.then((tag) => {
      if (here && tag && isNewer(tag)) setNewer(tag)
    })
    return () => {
      here = false
    }
  }, [online, client])
  return newer
}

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

/** Most changes are saved before anyone could read that they are being saved. */
const SLOW_MS = 400

/** Whether there are games on the shelf that need not be installed. */
const COLLECTS = LISTED.length > 0

const TOGGLES: ToggleRow[] = [
  {
    key: 'cases3d',
    title: '3D cases',
    description: 'Turn off for a flat shelf, which is lighter on the console.',
  },
  {
    key: 'reducedMotion',
    title: 'Reduce motion',
    description: 'Skip shelf movement, moving light, artwork fades and Cinema transitions.',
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

/** What of the console may be heard, in the order in which it is stepped through. */
const SOUNDS = [
  { effects: true, music: true, name: 'Effects and music' },
  { effects: true, music: false, name: 'Effects only' },
  { effects: false, music: true, name: 'Music only' },
  { effects: false, music: false, name: 'Off' },
] as const

/** The text of a row, with its lines close together: so many rows need the room between them. */
function Line({ children, muted }: { children: string; muted?: boolean }) {
  const focused = useOnSelection()
  return (
    <Text
      className={cn(
        muted ? 'text-sm leading-[26px]' : 'text-base font-medium leading-[32px]',
        rowTextClass(focused, muted ? 'muted' : undefined),
      )}
    >
      {children}
    </Text>
  )
}

function SettingsPage() {
  const [first] = useState(opensAt.row)
  useEffect(() => {
    opensAt.row = 'appearance'
  }, [])
  const [appearance, show] = useState(false)
  const anchor = useRef<NativeHandle>(null)
  const router = useRouter()
  const { settings, update } = useSettings()
  const online = useOnline()
  const preview = useAppInfo().platform !== 'ps5'
  const home = useHome()
  const newer = useNewerRelease(online)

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

  /** What was switched and is not on the console yet: saving waits for an artwork look-up. */
  const [saving, setSaving] = useState<Toggle>()
  const flip = async (key: NonNullable<Toggle>, on: boolean) => {
    const slow = setTimeout(() => setSaving(key), SLOW_MS)
    await update({ [key]: on })
    clearTimeout(slow)
    setSaving((now) => (now === key ? undefined : now))
  }

  const heard = SOUNDS.findIndex(
    ({ effects, music }) => effects === settings.effects && music === settings.music,
  )
  const nextSounds = () => {
    const { effects, music } = SOUNDS[(heard + 1) % SOUNDS.length] ?? SOUNDS[0]
    void update({ effects, music })
  }

  const showText =
    (text?: string) =>
    ({ focused }: { focused: boolean }) => (
      <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>{text}</Text>
    )
  const showSwitch =
    (on: boolean, doing?: string) =>
    ({ focused }: { focused: boolean }) => (
      <View className="flex-row items-center gap-5">
        {doing ? (
          <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>{doing}</Text>
        ) : null}
        <Switch focusable={false} checked={on} className="min-h-0 px-0" />
      </View>
    )
  const toggle = ({ key, title, description, on = settings[key], disabled }: ToggleRow) => ({
    key,
    title,
    description,
    disabled,
    onPress: () => void flip(key, !on),
    trailing: showSwitch(on, saving === key ? 'Saving…' : undefined),
  })

  return (
    <View className="flex-1 gap-5 px-[96px] pb-[30px] pt-[48px]">
      <View className="flex-row items-end justify-between px-6">
        <Text className="text-3xl font-bold text-ps-text">Settings</Text>
        <Text testID="version" className="text-sm leading-[26px] text-ps-text-muted">
          {newer
            ? `Version ${VERSION} · ${newer} is out: github.com/reinkaoss/Kura-Launcher`
            : `Version ${VERSION}`}
        </Text>
      </View>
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
              opensAt.row = 'tab-names'
              void router.navigate({ to: '/tabs' })
            },
          },
          toggle({
            key: 'onlineArt',
            title: 'Look for artwork online',
            description: preview
              ? 'When enabled, the preview also asks the PlayStation Store.'
              : 'Finds covers, backgrounds, logos and descriptions, and a newer version of this app. PlayStation is never contacted.',
            on: online,
          }),
          {
            key: 'cover-key',
            title: 'SteamGridDB key',
            description: `With a free key of your own, more covers, backgrounds and logos are found${
              online ? '.' : ', once “Look for artwork online” is on.'
            }`,
            onPress: askKey,
            trailing: showText(settings.steamGridDbKey ? 'Saved' : 'Not set'),
          },
          {
            key: 'sounds',
            title: 'Sounds',
            description:
              'Your own console’s sounds, and the music of the selected game. Needs websrv.',
            onPress: nextSounds,
            trailing: showText(SOUNDS[heard]?.name),
          },
          ...TOGGLES.filter((row) => COLLECTS || row.key !== 'showCollection').map((row) =>
            // Only the 3D shelf sets the light.
            toggle({ ...row, disabled: row.key === 'lightBar' && !settings.cases3d }),
          ),
          {
            key: 'home',
            title: 'Use as home screen',
            description: preview
              ? 'On the console only: this app comes back after a game and after the PS button.'
              : 'This app comes back after a game and after the PS button. A small program does that.',
            disabled: preview || !home.known,
            onPress: () => void home.flip(),
            trailing: showSwitch(home.on, home.busy ? 'One moment…' : undefined),
          },
        ].map((item) => ({
          ...item,
          title: <Line>{item.title}</Line>,
          description: <Line muted>{item.description}</Line>,
          autoFocus: item.key === first,
          // All of them fit on the page, so that none is ever cut in half.
          className: 'h-[70px] min-h-0 py-0',
        }))}
      />
      <View className="flex-row justify-end">
        <Controls items={BASIC} />
      </View>
    </View>
  )
}
