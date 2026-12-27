import { FocusScope, type NativeHandle, Text, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import type { RefObject } from 'react'
import { Switch } from '@/components/ui/switch'
import { Controls } from './controls'
import { type Look, looks, presets } from './layout'
import { useLayout } from './layout-store'

const switches = [
  ['clock', 'Clock', 'Show the time beside your avatar.'],
  ['label', 'Case label', 'Show the system and title beside the selected case.'],
  ['description', 'Description', 'Show a line about the game below its logo.'],
  ['stats', 'Game stats', 'Show play time, trophies and last played on the home screen.'],
  ['hints', 'Button hints', 'Show shortcuts at the bottom of the home screen.'],
] as const
const delays = [0, 15, 30, 60, 120, 300]
const captions = {
  Classic: '3D shelf with all game information and controls.',
  Collector: 'Gallery by default, with no automatic idle screen.',
  Minimal: 'Keep the title and actions. Hide captions, stats and shortcuts.',
  Cinematic: 'Put the artwork first. Show the idle screen after 30 seconds.',
}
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
  const next = presets[(presets.indexOf(look.preset) + 1) % presets.length] ?? 'Classic'
  return (
    <Overlay align="none" onBack={close}>
      <FocusScope
        {...focus}
        className="absolute bottom-0 left-0 right-0 top-0 gap-6 bg-ps-bg px-[96px] py-[56px]"
      >
        <Text className="px-6 text-3xl font-light text-white">Appearance</Text>
        <SettingsList
          items={[
            {
              key: 'preset',
              autoFocus: true,
              title: 'Preset',
              description: `${captions[look.preset]} Individual tab views take priority.`,
              onPress: () => change({ preset: next, ...looks[next] }),
              trailing: ({ focused }) => (
                <Text
                  className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                >
                  {look.preset}
                </Text>
              ),
            },
            {
              key: 'delay',
              title: 'Cinematic idle',
              description:
                'Show the game artwork and clock after inactivity. Press any button to return.',
              onPress: () =>
                change({ idle: delays[(delays.indexOf(look.idle) + 1) % delays.length] ?? 0 }),
              trailing: ({ focused }) => (
                <Text
                  className={focused ? 'text-base text-ps-on-selection' : 'text-base text-white'}
                >
                  {look.idle ? `${look.idle} seconds` : 'Off'}
                </Text>
              ),
            },
            ...switches.map(([key, title, description]) => ({
              key,
              title,
              description,
              onPress: () => change({ [key]: !look[key] }),
              trailing: <Switch focusable={false} checked={look[key]} />,
            })),
          ]}
        />
        <View className="flex-row justify-end">
          <Controls
            items={[
              { button: 'cross', label: 'Change' },
              { button: 'circle', label: 'Back' },
            ]}
          />
        </View>
      </FocusScope>
    </Overlay>
  )
}
