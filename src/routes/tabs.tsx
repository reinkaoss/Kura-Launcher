import * as native from '@prosperokit/native/client'
import { type NativeHandle, Text, View } from '@prosperokit/react'
import { SettingsList } from '@prosperokit/ui'
import { Hint } from '@prosperokit/ui/primitives'
import { createFileRoute } from '@tanstack/react-router'
import { useRef } from 'react'
import { defaultShelfName, NAME_LENGTH, renameShelf, shelfName } from '@/components/shelf/top-bar'
import { toast } from '@/components/ui/toast'
import { type ShelfId, shelvesOf } from '@/lib/games'
import { useLibrary } from '@/lib/library'

export const Route = createFileRoute('/tabs')({ component: TabsPage })

function TabsPage() {
  const { games, settings, update } = useLibrary()
  const names = settings.tabNames
  const first = useRef<NativeHandle>(null)

  const askName = async (id: ShelfId) => {
    try {
      const typed = await native.ime.open({
        title: `Name of the “${defaultShelfName(id)}” tab (leave empty for the normal name)`,
        initial: shelfName(id, names),
        maxLength: NAME_LENGTH,
      })
      if (typed !== null) update({ tabNames: renameShelf(names, id, typed) })
    } catch (e) {
      toast({
        title: 'No keyboard',
        description: e instanceof Error ? e.message : String(e),
        variant: 'destructive',
      })
    }
  }

  const resetNames = () => {
    // This row goes away, so the focus is moved to one that stays.
    first.current?.focus()
    update({ tabNames: {} })
  }

  return (
    <View className="flex-1 gap-8 px-[96px] py-[56px]">
      <View className="gap-2 px-6">
        <Text className="text-3xl font-light text-ps-text">Tab names</Text>
        <Text className="text-sm text-ps-text-muted">
          Select a tab to rename it. Leave the name blank to restore its original name.
        </Text>
      </View>
      <SettingsList
        items={[
          ...shelvesOf(games).map((id, i) => {
            const renamed = shelfName(id, names) !== defaultShelfName(id)
            return {
              key: id,
              title: shelfName(id, names),
              description: renamed ? `Normally “${defaultShelfName(id)}”` : undefined,
              autoFocus: i === 0,
              ref: i === 0 ? first : undefined,
              onPress: () => askName(id),
              trailing: renamed
                ? ({ focused }: { focused: boolean }) => (
                    <Text className={focused ? 'text-ps-on-selection' : 'text-ps-text'}>
                      Renamed
                    </Text>
                  )
                : undefined,
            }
          }),
          ...(Object.keys(names).length > 0
            ? [
                {
                  key: 'normal-names',
                  title: 'Use the normal names',
                  description: 'Every tab gets back the name it came with',
                  onPress: resetNames,
                },
              ]
            : []),
        ]}
      />
      <View className="flex-row justify-end">
        <Hint />
      </View>
    </View>
  )
}
