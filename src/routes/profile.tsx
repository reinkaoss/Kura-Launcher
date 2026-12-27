import * as native from '@prosperokit/native/client'
import { type NativeHandle, Pressable, ScrollView, Text, View } from '@prosperokit/react'
import { UiIcon } from '@prosperokit/ui/primitives'
import { colors } from '@prosperokit/ui/theme'
import { createFileRoute } from '@tanstack/react-router'
import { Check } from 'lucide'
import { type RefObject, useRef } from 'react'
import { Avatar } from '@/components/shelf/avatar'
import { BASIC, Controls } from '@/components/shelf/controls'
import { Item } from '@/components/ui/item'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/lib/library'
import { chosenName, PROFILE_NAME_LENGTH, type Profile } from '@/lib/profile'
import { AVATARS, useConsoleProfile, useProfile } from '@/lib/use-profile'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/profile')({ component: ProfilePage })

/** Nine in a row across the page. */
const CIRCLE = 152

function ProfilePage() {
  const { settings, update } = useSettings()
  const { profile: own } = useConsoleProfile()
  const profile = useProfile()
  // Down from the name goes to the picture in use.
  const current = useRef<NativeHandle>(null)
  const drawn = AVATARS.some(({ id }) => id === settings.avatar)

  const askName = async () => {
    try {
      const typed = await native.ime.open({
        title: 'Your name (leave empty for the one on this console)',
        initial: profile.name,
        maxLength: PROFILE_NAME_LENGTH,
      })
      if (typed !== null) update({ profileName: chosenName(typed, own) })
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
      <Text className="px-6 text-3xl font-light text-ps-text">Local profile</Text>
      <ScrollView className="flex-1" contentContainerStyle={{ gap: 40, paddingBottom: 24 }}>
        <View className="flex-row items-center gap-10 px-6 pt-2">
          <Avatar profile={profile} size={192} />
          <View className="flex-1 gap-2">
            <Text
              testID="profile-name"
              numberOfLines={1}
              className="text-4xl font-light text-ps-text"
            >
              {profile.name}
            </Text>
            <Text className="text-base text-ps-text-muted">
              Your name and avatar only change in this app.
            </Text>
          </View>
        </View>
        <Item
          testID="profile-rename"
          title="Name"
          description={
            settings.profileName && own
              ? `“${own.name}” on this console`
              : 'Call yourself what you like'
          }
          autoFocus
          nextFocusDown={current}
          onPress={askName}
          trailing={({ focused }) => (
            <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>
              {settings.profileName ? 'Your own' : 'From this console'}
            </Text>
          )}
        />
        <View className="gap-6">
          <Text className="px-6 text-lg font-light text-ps-text">Avatar</Text>
          <View className="flex-row flex-wrap gap-[21px] px-6">
            <Choice
              testID="avatar-console"
              label="From this console"
              profile={{ name: profile.name, avatar: own?.avatar }}
              chosen={!drawn}
              handle={drawn ? undefined : current}
              onPress={() => update({ avatar: '' })}
            />
            {AVATARS.map(({ id, name, picture }) => (
              <Choice
                key={id}
                testID={`avatar-${id}`}
                label={name}
                profile={{ name: profile.name, avatar: picture }}
                chosen={id === settings.avatar}
                handle={id === settings.avatar ? current : undefined}
                onPress={() => update({ avatar: id })}
              />
            ))}
          </View>
        </View>
      </ScrollView>
      <View className="flex-row justify-end">
        <Controls items={BASIC} />
      </View>
    </View>
  )
}

interface ChoiceProps {
  testID: string
  label: string
  profile: Profile
  chosen: boolean
  /** Held by the one in use. */
  handle?: RefObject<NativeHandle | null>
  onPress: () => void
}

function Choice({ testID, label, profile, chosen, handle, onPress }: ChoiceProps) {
  return (
    <Pressable
      testID={testID}
      ref={handle}
      onPress={onPress}
      className="w-[168px] items-center gap-4 pt-2 transition-all duration-150 focus:scale-[1.05] active:scale-[0.98]"
    >
      {({ focused }) => (
        <>
          <View
            className="rounded-full"
            style={focused ? { outlineWidth: 4, outlineColor: '#ffffff', outlineOffset: 5 } : {}}
          >
            <Avatar profile={profile} size={CIRCLE} />
            {chosen ? (
              <View
                testID="avatar-chosen"
                className="absolute bottom-0 right-0 h-[44px] w-[44px] items-center justify-center rounded-full bg-ps-selection"
              >
                <UiIcon icon={Check} size={28} color={colors.onSelection} />
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            className={cn('text-xs', focused || chosen ? 'text-ps-text' : 'text-ps-text-muted')}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  )
}
