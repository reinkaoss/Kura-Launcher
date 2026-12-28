import { FocusScope, type NativeHandle, Pressable, Text, View } from '@prosperokit/react'
import { Overlay, UiIcon, useDialogFocus } from '@prosperokit/ui/primitives'
import { pageGradient } from '@prosperokit/ui/theme'
import { File, Folder, Link } from 'lucide'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { byName, type FileEntry, fileSize, inside, location } from '@/lib/game-files'
import type { Game } from '@/lib/games'
import { cue } from '@/lib/sounds'
import { listGameFolder } from '@/server/game-files'
import { Controls } from './controls'
import { ScrollBar } from './library-view'

const ROWS = 9
const unavailable =
  'These files could not be read. Check that websrv is running and that the drive of this game is connected.'
function date(seconds?: number) {
  if (!seconds) return '—'
  const d = new Date(seconds * 1000)
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : '—'
}

type Place = { folder: string; selected?: string }
type Listing = { folder: string; entries: FileEntry[]; failed: boolean }

export function GameFiles({
  game,
  close,
  anchor,
}: {
  game: Game
  close: () => void
  anchor: RefObject<NativeHandle | null>
}) {
  const focus = useDialogFocus({ returnFocusTo: anchor })
  const control = useRef<NativeHandle>(null)
  // The console may say where the game is only after this has opened.
  const [opened, setTrail] = useState<Place[]>([])
  const trail = opened.length > 0 || !game.path ? opened : [location(game.path)]
  const [info, setInfo] = useState<FileEntry>()
  const [listing, setListing] = useState<Listing>()
  const [index, setIndex] = useState(0)
  const [wanted, setLine] = useState(0)
  const held = useRef('')
  const { folder, selected } = trail.at(-1) ?? {}
  const titleId = game.id
  useEffect(() => {
    if (!folder) return
    let live = true
    setListing(undefined)
    async function load(path: string) {
      const entries: FileEntry[] = []
      let offset: number | undefined = 0
      while (live && offset !== undefined) {
        const page = await listGameFolder({ data: { titleId, path, offset } })
        if (!live) return
        if (!page) throw new Error('No listing')
        if (page.replace) entries.length = 0
        for (const entry of page.entries) entries.push(entry)
        offset = page.next
      }
      if (!live) return
      entries.sort(byName)
      setIndex(
        Math.max(
          0,
          entries.findIndex((e) => e.name === selected),
        ),
      )
      setListing({ folder: path, entries, failed: false })
    }
    void load(folder).catch(() => {
      if (live) setListing({ folder, entries: [], failed: true })
    })
    return () => {
      live = false
    }
  }, [folder, selected, titleId])
  const current = listing?.folder === folder ? listing : undefined
  const entries = current?.entries ?? []
  const item = entries[index]
  const first = Math.max(0, Math.min(index - 4, entries.length - ROWS))
  const path =
    info && folder
      ? inside(folder, info.name)
      : current?.failed && trail.length === 1
        ? game.path
        : folder
  // Wrap even names with no spaces. Keep every character accessible with the pad.
  const lines = path?.match(/[\s\S]{1,54}/gu) ?? []
  const page = info || current?.failed ? 10 : 2
  const more = lines.length > page
  // Fewer lines are left out once the folder could not be read.
  const line = Math.min(wanted, Math.max(0, lines.length - page))
  const back = () => {
    setLine(0)
    if (info) setInfo(undefined)
    else if (trail.length > 1) setTrail(trail.slice(0, -1))
    else close()
  }
  const open = () => {
    if (!folder || !item || info) return
    setLine(0)
    if (item.kind === 'folder')
      setTrail([
        ...trail.slice(0, -1),
        { folder, selected: item.name },
        { folder: inside(folder, item.name) },
      ])
    else setInfo(item)
  }
  return (
    <Overlay dim={false} align="none" onBack={back}>
      <FocusScope
        {...focus}
        className="absolute bottom-0 left-0 right-0 top-0"
        style={{ backgroundGradient: pageGradient }}
      >
        <Pressable
          testID="file-browser"
          ref={control}
          autoFocus
          nextFocusUp={control}
          nextFocusDown={control}
          nextFocusLeft={control}
          nextFocusRight={control}
          className="flex-1 px-[96px] pb-[36px] pt-[48px]"
          onPress={open}
          onKey={(e) => {
            const { phase, button } = e.nativeEvent
            // A button that is held is pressed again and again: the end is heard once.
            const again = phase === 'down' && held.current === button
            held.current = phase === 'down' ? button : ''
            if (phase !== 'down' || !['up', 'down', 'left', 'right'].includes(button)) return
            e.preventDefault()
            e.stopPropagation()
            if (more && (info || !item || button === 'left' || button === 'right')) {
              const next = Math.max(
                0,
                Math.min(
                  lines.length - page,
                  line + (button === 'up' || button === 'left' ? -1 : 1) * page,
                ),
              )
              if (next !== line || !again) cue(next === line ? 'edge' : 'move')
              setLine(next)
              return
            }
            if (info || !item) return
            const step =
              button === 'up' ? -1 : button === 'down' ? 1 : button === 'left' ? -ROWS : ROWS
            const next = Math.max(0, Math.min(entries.length - 1, index + step))
            if (next !== index || !again) cue(next === index ? 'edge' : 'move')
            setIndex(next)
          }}
        >
          <View className="flex-row items-center gap-6">
            <Text className="text-3xl font-light text-white">
              {info ? 'File information' : 'Game files'}
            </Text>
            <Text numberOfLines={1} className="flex-1 text-lg text-white/75">
              {game.title}
            </Text>
            <Text className="text-base text-white/80">Read only</Text>
          </View>
          <View className="mt-5 min-h-[88px]">
            {lines.slice(line, line + page).map((part, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed character offset identifies each segment
              <Text key={line + i} numberOfLines={1} className="text-lg text-white">
                {part}
              </Text>
            ))}
          </View>
          {info ? (
            <View className="mt-8 gap-4 rounded-lg bg-white/10 p-8">
              <Text className="text-base text-white/75">
                {info.kind === 'link' ? 'Link' : 'File name'}
              </Text>
              <Text numberOfLines={1} className="text-xl text-white">
                {info.name}
              </Text>
              <Text className="text-lg text-white">
                {info.size === undefined
                  ? 'Size unknown'
                  : `${fileSize(info.size)}   ·   ${info.size} bytes`}
              </Text>
              {info.modified ? (
                <Text className="text-base text-white">Modified {date(info.modified)}</Text>
              ) : null}
            </View>
          ) : !item ? (
            <View className="flex-1 justify-center items-center">
              <Text className="text-xl text-white">
                {!folder
                  ? 'No location was provided for this title.'
                  : !current
                    ? 'Reading folder…'
                    : current.failed
                      ? unavailable
                      : 'This folder is empty.'}
              </Text>
            </View>
          ) : (
            <>
              <View className="flex-row px-6 h-[56px] items-center">
                <Text className="flex-1 text-base text-white/75">Name</Text>
                <Text className="w-[260px] text-base text-white/75">Size</Text>
                <Text className="w-[240px] text-base text-white/75">Modified</Text>
              </View>
              <View className="gap-1">
                {entries.slice(first, first + ROWS).map((entry, i) => {
                  const active = index === first + i
                  const ink = active ? '#091323' : '#ffffff'
                  return (
                    <View
                      key={entry.name}
                      className={
                        active
                          ? 'h-[72px] flex-row items-center rounded-lg bg-white px-6'
                          : 'h-[72px] flex-row items-center rounded-lg bg-white/5 px-6'
                      }
                    >
                      <UiIcon
                        icon={
                          entry.kind === 'folder' ? Folder : entry.kind === 'link' ? Link : File
                        }
                        size={32}
                        color={active ? ink : entry.kind === 'folder' ? '#90d6ff' : ink}
                      />
                      <Text
                        className="flex-1 mx-5 text-lg"
                        numberOfLines={1}
                        style={{ color: ink }}
                      >
                        {entry.name}
                      </Text>
                      <Text className="w-[260px] text-base" style={{ color: ink }}>
                        {fileSize(entry.size)}
                      </Text>
                      <Text className="w-[240px] text-base" style={{ color: ink }}>
                        {date(entry.modified)}
                      </Text>
                    </View>
                  )
                })}
                {entries.length > ROWS ? (
                  <View className="absolute right-[-26px] top-0">
                    <ScrollBar
                      height={ROWS * 76 - 4}
                      shown={ROWS / entries.length}
                      at={first / (entries.length - ROWS)}
                    />
                  </View>
                ) : null}
              </View>
            </>
          )}
          <View className="flex-1" />
          <View className="flex-row items-center justify-between">
            <Text className="text-base text-white/75">
              {more
                ? `Path lines ${line + 1}–${Math.min(line + page, lines.length)} of ${lines.length}`
                : item && !info
                  ? `${index + 1} / ${entries.length}`
                  : ''}
            </Text>
            <Controls
              items={[
                ...(more
                  ? [
                      { button: 'left' as const, label: 'Previous path lines' },
                      { button: 'right' as const, label: 'Next path lines' },
                    ]
                  : []),
                ...(item && !info
                  ? [
                      {
                        button: 'cross' as const,
                        label: item.kind === 'folder' ? 'Open folder' : 'Information',
                      },
                    ]
                  : []),
                {
                  button: 'circle',
                  label: info ? 'Back' : trail.length > 1 ? 'Up one folder' : 'Close',
                },
              ]}
            />
          </View>
        </Pressable>
      </FocusScope>
    </Overlay>
  )
}
