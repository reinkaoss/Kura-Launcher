import { FocusScope, type NativeHandle, Text, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { pageGradient } from '@prosperokit/ui/theme'
import type { RefObject } from 'react'
import { Switch } from '@/components/ui/switch'
import { BASIC, Controls } from './controls'
import { backdrops, densities, spacings } from './density'
import { type Look, looks, presets } from './layout'
import { useLayout } from './layout-store'

const adjustments = [
  [
    'density',
    '3D case size',
    'Small fits more cases. Large makes low boxes bigger; those of a PS5 or PS4 hardly change.',
    densities,
  ],
  [
    'backdrop',
    'Behind the cases',
    'Light in the colours of the game, moving or still, or its picture, which Disc always has.',
    backdrops,
  ],
  ['spacing', 'Grid spacing', 'Adjust the space between covers in Gallery and Compact.', spacings],
] as const

const switches = [
  ['clock', 'Clock', 'Show the time on the home screen and in Cinema.'],
  [
    'logos',
    'Game logo',
    'Show the logo of the game instead of its title, as Disc and Orbit always do.',
  ],
  ['description', 'Description', 'In Bookshelf, Disc, Orbit and List, say what the game is about.'],
  ['stats', 'Game stats', 'Show play time and trophies. On the console this needs websrv.'],
  ['hints', 'Button hints', 'On the home screen, show what each button does.'],
] as const
const delays = [0, 15, 30, 60, 120, 300]
const captions = {
  Classic: 'Everything about the game with its case.',
  Collector: 'Tabs open as a gallery, and Cinema does not start by itself.',
  Minimal: 'Only the title, the console, the clock and the Play button.',
  Cinematic: 'Only the title, the console and the Play button, with Cinema after 30 seconds.',
}
const waits = (seconds: number) =>
  seconds === 0
    ? 'Off'
    : seconds < 60
      ? `After ${seconds} seconds`
      : seconds === 60
        ? 'After 1 minute'
        : `After ${seconds / 60} minutes`
export function Appearance({
  close,
  anchor,
}: {
  close: () => void
  anchor: RefObject<NativeHandle | null>
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const { preferences, save } = useLayout()
  const look = preferences.appearance
  const change = (patch: Partial<Look>) =>
    save({ ...preferences, appearance: { ...look, ...patch } })
  const base: Partial<Look> = looks[look.preset]
  const edited = Object.entries(base).some(([key, value]) => look[key as keyof Look] !== value)
  const following = presets[(presets.indexOf(look.preset) + 1) % presets.length] ?? 'Classic'
  // First back to the preset as it was, so that a change is undone with one press.
  const next = edited ? look.preset : following
  return (
    <Overlay align="none" onBack={close}>
      <FocusScope
        {...focus}
        className="absolute bottom-0 left-0 right-0 top-0 gap-5 px-[96px] pb-[30px] pt-[48px]"
        style={{ backgroundGradient: pageGradient }}
      >
        <Text className="px-6 text-3xl font-bold text-white">Appearance</Text>
        <SettingsList
          items={[
            {
              key: 'preset',
              autoFocus: true,
              title: 'Preset',
              description: edited
                ? `Based on ${look.preset}. Press to go back to it.`
                : captions[look.preset],
              onPress: () => change({ preset: next, ...looks[next] }),
              trailing: ({ focused }: { focused: boolean }) => (
                <Text
                  className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                >
                  {edited ? 'Custom' : look.preset}
                </Text>
              ),
            },
            {
              key: 'delay',
              title: 'Cinema',
              description:
                'Show only the picture of the game when no button is pressed for a while.',
              onPress: () =>
                change({ idle: delays[(delays.indexOf(look.idle) + 1) % delays.length] ?? 0 }),
              trailing: ({ focused }: { focused: boolean }) => (
                <Text
                  className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                >
                  {waits(look.idle)}
                </Text>
              ),
            },
            ...adjustments.map(([key, title, description, values]) => {
              const choices: readonly string[] = values
              const current = preferences[key]
              const next = choices[(choices.indexOf(current) + 1) % choices.length]
              return {
                key,
                title,
                description,
                onPress: () => save({ ...preferences, [key]: next }),
                trailing: ({ focused }: { focused: boolean }) => (
                  <Text
                    className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                  >
                    {current}
                  </Text>
                ),
              }
            }),
            ...switches.map(([key, title, description]) => ({
              key,
              title,
              description,
              onPress: () => change({ [key]: !look[key] }),
              trailing: <Switch focusable={false} checked={look[key]} className="min-h-0 px-0" />,
            })),
          ].map((item) => ({ ...item, className: 'h-[76px] min-h-0 py-0' }))}
        />
        <View className="flex-row justify-end">
          <Controls items={BASIC} />
        </View>
      </FocusScope>
    </Overlay>
  )
}
