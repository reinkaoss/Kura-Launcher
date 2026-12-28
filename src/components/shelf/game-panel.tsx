import { FocusScope, type NativeHandle, ScrollView, Text, View } from '@prosperokit/react'
import { Overlay, useDialogFocus } from '@prosperokit/ui/primitives'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Eye,
  EyeOff,
  Folder,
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
import { Children, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { MenuRow } from '@/components/ui/dropdown-menu'
import { toast } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { lookNow } from '@/lib/look-ups'
import { isTile, SYSTEM_IDS, type SystemId, system } from '@/lib/systems'
import { type CoverChoice, saveCover, searchCovers } from '@/server/covers'
import { BASIC, Controls } from './controls'
import { CoverGrid } from './cover-grid'
import { GameFiles } from './game-files'
import { createCollection } from './home'
import { askText } from './keyboard'
import { toggleMember } from './layout'
import { useLayout } from './layout-store'
import { ScrollBar, scrolled } from './library-view'
import { Lines } from './lines'
import { SystemBadge } from './system-badge'

type Page = 'files' | 'collections' | 'menu' | 'system' | 'cover'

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

/** What went wrong while looking for covers, as far as it can be helped. */
function message(error: unknown): string {
  console.error('covers:', error)
  const text = error instanceof Error ? error.message : ''
  return text.includes('key')
    ? 'SteamGridDB did not accept your key. You can enter it again in Settings.'
    : 'Covers could not be loaded. Check the internet connection.'
}

/** The panel on the right that Options and Sort open. The hints stand where the page has them. */
export const PANEL =
  'absolute bottom-0 right-0 top-0 w-[720px] gap-6 bg-ps-bg-elevated px-10 pb-[30px] pt-[48px]'

/** What the panel is about, at the top of it. */
export const PANEL_TITLE = 'text-[38px] font-bold leading-[54px] text-white'

/** The height of a row, and how many of them fit below a title of two lines. */
const ROW = 72
const MOST_ROWS = 10

/**
 * A list of rows in the panel. It is as high as a number of whole ones, so that no name is cut
 * in half at its ends, and a bar beside them says when there are more.
 */
export function PanelList({ children }: { children: ReactNode }) {
  const [at, setAt] = useState(0)
  const count = Children.count(children)
  const height = Math.min(count, MOST_ROWS) * ROW
  return (
    <View className="flex-1">
      <ScrollView style={{ height, flexGrow: 0 }} onScroll={(e) => setAt(scrolled(e.nativeEvent))}>
        {children}
      </ScrollView>
      {count > MOST_ROWS ? (
        <View className="absolute right-[-22px] top-0">
          <ScrollBar height={height} at={at} shown={MOST_ROWS / count} />
        </View>
      ) : null}
    </View>
  )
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

  if (page === 'files')
    return <GameFiles key={game.id} game={game} anchor={returnFocusTo} close={back} />
  return (
    <Overlay dim={false} align="none" onBack={back} testID="game-panel">
      <FocusScope key={page} {...focus} className={PANEL}>
        <View className="gap-2 px-5">
          <View className="h-[48px] flex-row items-center">
            {page === 'menu' ? (
              <SystemBadge id={game.system} />
            ) : (
              <Text className="text-base font-normal text-white/80">
                {page === 'collections'
                  ? 'Collections'
                  : page === 'system'
                    ? isTile(game.system)
                      ? 'Where does this app belong?'
                      : 'Which console is this game from?'
                    : 'Choose a cover'}
              </Text>
            )}
          </View>
          <Lines width={600} size={38} bold className="text-white">
            {game.title}
          </Lines>
        </View>
        {page === 'collections' ? (
          <PanelList>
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
                // Taken off the tab that is open now, the game goes, and this with it.
                onPress={() => save(toggleMember(preferences, c.id, game.id))}
              >
                {c.name}
              </MenuRow>
            ))}
          </PanelList>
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
  const kind = isTile(game.system) ? 'app' : 'game'
  const rename = async () => {
    const title = await askText({
      title: `Rename ${kind} (leave empty for its own name)`,
      initial: game.title,
      maxLength: 120,
    })
    if (title !== null) onEdit({ title: title.trim() || undefined })
  }
  return (
    <ScrollView className="flex-1">
      {canPlay ? (
        <>
          <MenuRow testID="menu-play" icon={Play} autoFocus={from === 'menu'} onPress={onPlay}>
            {isTile(game.system) ? 'Open' : 'Play Game'}
          </MenuRow>
          <View className="h-5" />
        </>
      ) : null}
      <MenuRow
        testID="menu-details"
        icon={Info}
        autoFocus={from === 'menu' && !canPlay}
        onPress={onDetails}
      >
        {kind === 'app' ? 'Details' : 'Game details'}
      </MenuRow>
      <MenuRow
        icon={Folder}
        testID="menu-files"
        autoFocus={from === 'files'}
        onPress={() => onPage('files')}
      >
        Show files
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
        autoFocus={from === 'system'}
        shortcut={system(game.system).short}
        onPress={() => onPage('system')}
      >
        Console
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
      <View className="h-5" />
      <MenuRow
        testID="menu-hide"
        icon={game.hidden ? Eye : EyeOff}
        onPress={() => onEdit({ hidden: !game.hidden })}
      >
        {game.hidden ? `Show this ${kind}` : `Hide this ${kind}`}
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
    <PanelList>
      {SYSTEM_IDS.filter((id) => id !== 'app' || id === current).map((id) => (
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
          {id === 'media' ? 'Media and homebrew' : system(id).name}
        </MenuRow>
      ))}
    </PanelList>
  )
}

function Covers({
  game,
  coverKey,
  online,
  onEdit,
  onDone,
}: GamePanelProps & { onDone: () => void }) {
  const client = useQueryClient()
  const search = useQuery({
    enabled: online,
    queryKey: ['covers', game.system, game.title, coverKey !== ''],
    queryFn: () =>
      lookNow(client, () =>
        searchCovers({ data: { system: game.system, title: game.title, key: coverKey } }),
      ),
  })
  const [saving, setSaving] = useState<string>()
  /** Whether one of the covers has the focus, and not a row above them. */
  const [among, setAmong] = useState(false)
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
      console.error('cover:', e)
      toast({
        title: 'The cover was not saved',
        description: 'Check the internet connection, then try again.',
        variant: 'destructive',
      })
    }
  }

  const note = !online
    ? 'To choose from more covers, turn on “Look for artwork online” in Settings.'
    : search.isPending
      ? 'Looking for covers…'
      : search.error
        ? message(search.error)
        : coverKey
          ? search.data.length
            ? undefined
            : 'No covers found. Renaming it to its full title often helps.'
          : 'Add your SteamGridDB key in Settings to see more covers.'

  return (
    <ScrollView className="flex-1" contentContainerStyle={{ gap: 16, paddingBottom: 24 }}>
      <View>
        <MenuRow
          testID="cover-auto"
          autoFocus={game.chosen !== 'plain'}
          indicator="check"
          checked={game.chosen === undefined}
          onFocus={() => setAmong(false)}
          onPress={() => {
            onEdit({ cover: undefined })
            onDone()
          }}
        >
          Automatic
        </MenuRow>
        <MenuRow
          testID="cover-plain"
          autoFocus={game.chosen === 'plain'}
          indicator="check"
          checked={game.chosen === 'plain'}
          onFocus={() => setAmong(false)}
          onPress={() => {
            onEdit({ cover: 'plain' })
            onDone()
          }}
        >
          Title only, no picture
        </MenuRow>
      </View>
      {game.chosen === 'own' ? (
        <Text className="px-5 text-base text-white/80">You picked the cover it has now.</Text>
      ) : null}
      {note ? <Text className="px-5 text-base text-white/80">{note}</Text> : null}
      <CoverGrid
        choices={search.data ?? []}
        saving={saving}
        among={among}
        onFocus={() => setAmong(true)}
        onChoose={choose}
      />
    </ScrollView>
  )
}
