import { FocusScope, type NativeHandle, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import type { RefObject } from 'react'
import { MenuRow } from '@/components/ui/dropdown-menu'
import { Controls } from './controls'
import { type Sort, sortLabels, sorts } from './layout'

export function SortMenu({
  anchor,
  name,
  current,
  select,
  close,
  sample,
}: {
  anchor: RefObject<NativeHandle | null>
  name: string
  current: Sort
  select: (order: Sort) => void
  close: () => void
  sample: boolean
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  return (
    <Overlay align="none" onBack={close}>
      <FocusScope
        {...focus}
        className="absolute bottom-0 right-0 top-0 w-[680px] gap-8 bg-ps-bg-elevated px-10 py-[64px]"
      >
        <View className="gap-2 px-5">
          <Text numberOfLines={1} className="text-base text-ps-text-muted">
            {name}
          </Text>
          <Text className="text-3xl font-light text-white">Sort by</Text>
        </View>
        <View>
          {sorts.map((order) => (
            <MenuRow
              key={order}
              indicator="check"
              checked={order === current}
              autoFocus={order === current}
              onPress={() => select(order)}
            >
              {sortLabels[order]}
            </MenuRow>
          ))}
        </View>
        <View className="flex-1 gap-3 px-5">
          <Text className="text-sm text-ps-text-muted">Pinned games stay first.</Text>
          {sample ? (
            <Text className="text-sm text-ps-text-muted">
              Last played uses sample dates in this preview.
            </Text>
          ) : null}
        </View>
        <View className="flex-row justify-end">
          <Controls
            items={[
              { button: 'cross', label: 'Apply' },
              { button: 'circle', label: 'Cancel' },
            ]}
          />
        </View>
      </FocusScope>
    </Overlay>
  )
}
