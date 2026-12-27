import * as native from '@prosperokit/native/client'
import { FocusScope, type NativeHandle, ScrollView, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { useQuery } from '@tanstack/react-query'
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
import { type CoverChoice, saveCover, searchCovers } from '@/server/covers'
import { BASIC, Controls } from './controls'
import { CoverGrid } from './cover-grid'
import { createCollection } from './home'
import { toggleMember } from './layout'
import { useLayout } from './layout-store'
import { Lines } from './lines'

type Page = 'collections' | 'menu' | 'system' | 'cover'

interface GamePanelProps {
  game: Game
  /** Whether pressing play would do anything. */
  canPlay: boolean
  pinned: boolean
  onDetails: () => void
  onPin: () => void
  /** The player's own SteamGridDB key, or nothing. */
  coverKey: string
  /** Whether covers may be looked for on the internet. */
  online: boolean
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
          <Lines width={600} size={40} className="font-light text-ps-text">
            {game.title}
          </Lines>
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
          <Controls items={BASIC} />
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

function Covers({
  game,
  coverKey,
  online,
  onEdit,
  onDone,
}: GamePanelProps & { onDone: () => void }) {
  const search = useQuery({
    enabled: online,
    queryKey: ['covers', game.system, game.title, coverKey !== ''],
    queryFn: () =>
      searchCovers({ data: { system: game.system, title: game.title, key: coverKey } }),
  })
  const [saving, setSaving] = useState<string>()
  // A cover that is still loading when the page is left is dropped: the shelf has moved on.
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const choose = async (choice: CoverChoice) => {
    if (saving) return
    setSaving(choice.url)
    try {
      const cover = await saveCover({ data: { id: game.id, url: choice.url } })
      if (!here.current) return
      onEdit({ cover })
      onDone()
    } catch (e) {
      if (!here.current) return
      setSaving(undefined)
      toast({ title: 'Cover not saved', description: message(e), variant: 'destructive' })
    }
  }

  const note = !online
    ? 'Settings → “Look for artwork online” is off, so there is nothing more to choose from.'
    : search.isPending
      ? 'Looking for covers…'
      : search.error
        ? `Covers could not be loaded. ${message(search.error)}`
        : coverKey
          ? search.data.length
            ? undefined
            : 'No covers found. Renaming the game to its full title often helps.'
          : 'Add your SteamGridDB key in Settings to see more covers.'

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
          Automatic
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
      {note ? <Text className="px-5 text-base text-ps-text-muted">{note}</Text> : null}
      <CoverGrid choices={search.data ?? []} saving={saving} onChoose={choose} />
    </ScrollView>
  )
}
