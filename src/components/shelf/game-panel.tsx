import * as native from '@prosperokit/native/client'
import { FocusScope, type NativeHandle, ScrollView, Text, View } from '@prosperokit/react'
import { Hint, Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import {
  Eye,
  EyeOff,
  FolderPlus,
  Gamepad2,
  Image as ImageIcon,
  Info,
  Pencil,
  Pin,
  PinOff,
  Play,
  RotateCcw,
} from 'lucide'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { MenuRow, MenuSeparator } from '@/components/ui/dropdown-menu'
import { toast } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { isTile, SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { createCollection } from './home'
import { toggleMember } from './layout'
import { useLayout } from './layout-store'

type Page = 'collections' | 'menu' | 'system' | 'cover'

interface GamePanelProps {
  game: Game
  /** Whether pressing play would do anything. */
  canPlay: boolean
  pinned: boolean
  onDetails: () => void
  onPin: () => void
  returnFocusTo: RefObject<NativeHandle | null>
  onClose: () => void
  onPlay: () => void
  onEdit: (change: Edit) => void
  /** Shows the case as another system's box while choosing; `null` ends it. */
  onPreview: (id: SystemId | null) => void
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What the Options button opens: everything about one game, beside its case. */
export function GamePanel(props: GamePanelProps) {
  const { game, onClose, returnFocusTo, onPreview } = props
  const { preferences, save } = useLayout()
  const focus = useDialogFocus({ returnFocusTo })
  const [page, setPage] = useState<Page>('menu')
  // The row a page was opened from takes the focus again.
  const [from, setFrom] = useState<Page>('menu')

  const back = () => {
    if (page === 'menu') return onClose()
    onPreview(null)
    setFrom(page)
    setPage('menu')
  }

  return (
    <Overlay dim={false} align="none" onBack={back} testID="game-panel">
      <FocusScope
        key={page}
        {...focus}
        className="absolute bottom-0 right-0 top-0 w-[720px] gap-8 bg-ps-bg-elevated px-10 py-[56px]"
      >
        <View className="gap-2 px-5">
          <Text className="text-base font-normal text-ps-text-muted">
            {page === 'collections'
              ? 'Collections'
              : page === 'system'
                ? 'Which system is this game from?'
                : page === 'cover'
                  ? 'Choose a cover'
                  : system(game.system).name}
          </Text>
          <Text numberOfLines={1} className="text-2xl font-light text-ps-text">
            {game.title}
          </Text>
        </View>
        {page === 'collections' ? (
          <ScrollView className="flex-1">
            <MenuRow
              icon={FolderPlus}
              autoFocus
              onPress={() => void createCollection(preferences, save, game)}
            >
              New collection
            </MenuRow>
            {preferences.collections.map((c) => (
              <MenuRow
                key={c.id}
                indicator="check"
                checked={c.members.includes(game.id)}
                onPress={() => {
                  save(toggleMember(preferences, c.id, game.id))
                  if (c.members.includes(game.id)) onClose()
                }}
              >
                {c.name}
              </MenuRow>
            ))}
          </ScrollView>
        ) : null}
        {page === 'menu' ? <Menu {...props} from={from} onPage={setPage} /> : null}
        {page === 'system' ? <Systems {...props} onDone={back} /> : null}
        {page === 'cover' ? <Covers {...props} onDone={back} /> : null}
        <View className="flex-row justify-end px-5">
          <Hint />
        </View>
      </FocusScope>
    </Overlay>
  )
}

function Menu({
  game,
  canPlay,
  pinned,
  onPin,
  onDetails,
  from,
  onPlay,
  onEdit,
  onPage,
}: GamePanelProps & { from: Page; onPage: (page: Page) => void }) {
  const rename = async () => {
    try {
      const title = await native.ime.open({ title: 'Title', initial: game.title, maxLength: 120 })
      if (title !== null) onEdit({ title: title.trim() || undefined })
    } catch (e) {
      toast({ title: 'No keyboard', description: message(e), variant: 'destructive' })
    }
  }
  return (
    <ScrollView className="flex-1">
      {canPlay ? (
        <>
          <MenuRow testID="menu-play" icon={Play} autoFocus={from === 'menu'} onPress={onPlay}>
            {isTile(game.system) ? 'Open' : 'Play'}
          </MenuRow>
          <MenuSeparator />
        </>
      ) : null}
      <MenuRow icon={Info} onPress={onDetails}>
        Game details
      </MenuRow>
      <MenuRow
        icon={FolderPlus}
        autoFocus={from === 'collections'}
        onPress={() => onPage('collections')}
      >
        Collections
      </MenuRow>
      <MenuRow
        testID="menu-system"
        icon={Gamepad2}
        autoFocus={from === 'system' || (from === 'menu' && !canPlay)}
        shortcut={system(game.system).short}
        onPress={() => onPage('system')}
      >
        System
      </MenuRow>
      <MenuRow testID="menu-title" icon={Pencil} onPress={rename}>
        Rename
      </MenuRow>
      <MenuRow
        testID="menu-cover"
        icon={ImageIcon}
        autoFocus={from === 'cover'}
        onPress={() => onPage('cover')}
      >
        Cover
      </MenuRow>
      <MenuRow testID="menu-pin" icon={pinned ? PinOff : Pin} onPress={onPin}>
        {pinned ? 'Unpin from front' : 'Pin to front'}
      </MenuRow>
      <MenuSeparator />
      <MenuRow
        testID="menu-hide"
        icon={game.hidden ? Eye : EyeOff}
        onPress={() => onEdit({ hidden: !game.hidden })}
      >
        {game.hidden ? 'Show on the shelf' : 'Hide from the shelf'}
      </MenuRow>
      {game.edited ? (
        <MenuRow
          testID="menu-reset"
          icon={RotateCcw}
          onPress={() => onEdit({ system: undefined, title: undefined, cover: undefined })}
        >
          Undo my changes
        </MenuRow>
      ) : null}
    </ScrollView>
  )
}

/** Long enough to scroll past a system without its box being built. */
const PREVIEW_DELAY = 140

function Systems({ game, onEdit, onPreview, onDone }: GamePanelProps & { onDone: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // The case changes while previewing; the tick stays with the saved system.
  const [current] = useState(game.system)
  return (
    <ScrollView className="flex-1">
      {SYSTEM_IDS.map((id) => (
        <MenuRow
          key={id}
          testID={`system-${id}`}
          indicator="check"
          checked={id === current}
          autoFocus={id === current}
          shortcut={id === game.detected.system ? 'Detected' : undefined}
          onFocus={() => {
            clearTimeout(timer.current)
            timer.current = setTimeout(() => onPreview(id), PREVIEW_DELAY)
          }}
          onPress={() => {
            clearTimeout(timer.current)
            onEdit({ system: id })
            onDone()
          }}
        >
          {system(id).name}
        </MenuRow>
      ))}
    </ScrollView>
  )
}

function Covers({ onEdit, onDone }: GamePanelProps & { onDone: () => void }) {
  return (
    <ScrollView className="flex-1" contentContainerStyle={{ gap: 16, paddingBottom: 24 }}>
      <View>
        <MenuRow
          testID="cover-auto"
          autoFocus
          onPress={() => {
            onEdit({ cover: undefined })
            onDone()
          }}
        >
          Use library artwork
        </MenuRow>
        <MenuRow
          testID="cover-plain"
          onPress={() => {
            onEdit({ cover: 'plain' })
            onDone()
          }}
        >
          Title only, no picture
        </MenuRow>
      </View>
    </ScrollView>
  )
}
