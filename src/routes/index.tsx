import * as native from '@prosperokit/native/client'
import {
  type KeyPayload,
  type NativeEvent,
  type NativeHandle,
  Pressable,
  Text,
  useAppInfo,
  usePadButton,
  View,
} from '@prosperokit/react'
import type { HintItem } from '@prosperokit/ui/primitives'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Controls } from '@/components/shelf/controls'
import { Details } from '@/components/shelf/details'
import { FlatShelf, flatPlaces } from '@/components/shelf/flat-shelf'
import { GameInfo } from '@/components/shelf/game-info'
import { GamePanel } from '@/components/shelf/game-panel'
import { lastPlace, setLastPlace, useHistory, useLocalLibrary } from '@/components/shelf/home'
import { Idle, useInactivity } from '@/components/shelf/idle'
import {
  cycleView,
  dimensions,
  gamesForTab,
  homeTabs,
  navigate,
  orderedTabs,
  sortLabels,
  tabNames,
  viewFor,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { LibraryView } from '@/components/shelf/library-view'
import { SortMenu } from '@/components/shelf/sort-menu'
import { StageView } from '@/components/shelf/stage-view'
import { SystemBadge } from '@/components/shelf/system-badge'
import { shelfName, TopBar } from '@/components/shelf/top-bar'
import { toast } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { useHeroes, useLogos, useOnline, useSettings } from '@/lib/library'
import { startIsOver, useSafeStart } from '@/lib/safe-start'
import { stage, toShelf } from '@/lib/stage'
import { isTile, type SystemId } from '@/lib/systems'

export const Route = createFileRoute('/')({ component: ShelfPage })

/** `panel`: the case in focus is held beside the Options panel. */
type Mode = 'sort' | 'details' | 'ambient' | 'shelf' | 'panel' | 'launching'

/** How many games fit on the screen: their pictures are looked for before they are in focus. */
const AHEAD = 7

// Each is said once each time the app is started.
let failureTold = false
let listTold = false

function ShelfPage() {
  const router = useRouter()
  const { platform, titleId } = useAppInfo()
  const { ready: settingsReady } = useSettings()
  const { games, ready, from, settings, update, edit, preview } = useLocalLibrary()
  const [place, setPlace] = useState(lastPlace)
  const [mode, setMode] = useState<Mode>('shelf')
  const [asSystem, setAsSystem] = useState<SystemId | null>(null)
  const [started, setStarted] = useState(false)
  const shelfRef = useRef<NativeHandle | null>(null)

  const { preferences, save, ready: layoutReady } = useLayout()
  const online = useOnline()
  const logos = useLogos()
  const look = preferences.appearance
  const history = useHistory(games)
  const shelves = useMemo(
    () => orderedTabs(homeTabs(games, preferences), preferences),
    [games, preferences],
  )
  const wanted = place ?? (settings.place as typeof place)
  const shelf = wanted && shelves.includes(wanted.shelf) ? wanted.shelf : 'all'
  const layout = viewFor(preferences, shelf)
  const browsing = layout !== 'Shelf'
  const onShelf = useMemo(
    () => gamesForTab(games, shelf, preferences, history),
    [games, shelf, preferences, history],
  )

  // Stays in the same spot when the game that was there is gone.
  const at = useRef(0)
  const found = onShelf.findIndex((g) => g.id === wanted?.game)
  const index = found >= 0 ? found : Math.max(0, Math.min(at.current, onShelf.length - 1))
  const game = onShelf[index]
  // The one in focus, those on the screen beside it, and the one to go back to.
  const near = useMemo(
    () => [...onShelf.slice(index, index + AHEAD), ...onShelf.slice(Math.max(0, index - 1), index)],
    [onShelf, index],
  )
  useHeroes(near, settings.steamGridDbKey)
  useEffect(() => {
    at.current = index
  }, [index])
  useEffect(() => {
    setLastPlace({ shelf, game: game?.id })
  }, [shelf, game?.id])

  // ── 3D or plain ───────────────────────────────────────────────────────────
  // The 3D shelf is native code. It runs only when it is switched on, did not
  // take the app down the last time it was started, and is still answering.
  const canStart = !browsing && settingsReady && layoutReady
  const failed = useSyncExternalStore(stage.subscribe, () => stage.failed)
  const allowed = useSafeStart(canStart && settings.cases3d && !failed, () => {
    update({ cases3d: false })
    toast({
      title: '3D cases are switched off',
      description:
        'The app closed while starting them last time. Settings can switch them on again.',
      duration: 10000,
    })
  })
  const three = allowed && !failed
  const plain = canStart && (!settings.cases3d || Boolean(failed))
  const drawing = started && three
  useEffect(() => {
    if (three) return
    setStarted(false)
  }, [three])
  useEffect(() => {
    if (!failed || failureTold) return
    failureTold = true
    toast({
      title: 'The 3D shelf stopped',
      description: `It ${failed}, so this is the plain shelf. 3D is tried again the next time the app starts.`,
      duration: 10000,
    })
  }, [failed])

  // ── the shelf ─────────────────────────────────────────────────────────────
  const shown = useMemo(
    () => onShelf.map((g) => (asSystem && g.id === game?.id ? preview(g, asSystem) : g)),
    [onShelf, asSystem, game?.id, preview],
  )
  // Both renderers share the same case dimensions. Leave a gap before the info at x=1184.
  const places = browsing ? [] : flatPlaces(shown, index, false)
  const selectedCase = places[0]
  const clearColumn = places.every(({ left, width }) => left + width <= 1140)
  const cases = useMemo(() => shown.map((g) => toShelf(g, logos)), [shown, logos])
  useEffect(() => {
    if (!drawing) return
    stage.light = settings.lightBar
    stage.do('motion', { reduced: settings.reducedMotion })
  }, [drawing, settings.lightBar, settings.reducedMotion])
  // Before the games: a new list keeps a case held only if one still is.
  useEffect(() => {
    if (drawing) stage.do('lift', { on: mode === 'panel' })
  }, [drawing, mode])
  useEffect(() => {
    if (drawing && ready) stage.do('show', { games: cases, focus: at.current })
  }, [drawing, ready, cases])
  useEffect(() => {
    if (drawing) stage.do('focus', { index })
  }, [drawing, index])

  useEffect(() => {
    if (platform !== 'ps5' || !from || from === 'console' || listTold) return
    listTold = true
    toast({
      title: 'Installed games could not be listed',
      description:
        from === 'saved'
          ? 'ShadowMountPlus is not answering, so these are the games from last time.'
          : 'Start ShadowMountPlus 1.7 or newer, then open this app again.',
      duration: 8000,
    })
  }, [platform, from])

  // ── actions ───────────────────────────────────────────────────────────────
  const goTo = useCallback(
    (next: number) => {
      const target = onShelf[next]
      if (!target || next === at.current) return
      at.current = next
      setPlace({ shelf, game: target.id })
    },
    [onShelf, shelf],
  )

  const switchShelf = (step: number) => {
    const next = shelves[shelves.indexOf(shelf) + step]
    if (!next) return
    // The game in focus stays in focus when it is on the next shelf too.
    const stays = game && (next === 'all' || game.system === next)
    if (!stays) at.current = 0
    setPlace({ shelf: next, game: stays ? game.id : undefined })
  }

  const onConsole = platform === 'ps5'
  // The desktop preview has no console to check for installed games.
  const canPlay = (g: Game) => settings.launching && (g.installed || !onConsole)

  const play = async (g: Game) => {
    if (mode === 'launching') return
    if (!settings.launching) {
      toast('Starting games from the shelf is switched off in Settings.')
      return
    }
    if (!canPlay(g)) {
      toast(`${g.title} is not installed on this console.`)
      return
    }
    if (!onConsole) {
      toast(
        isTile(g.system) ? 'Apps open on the console only.' : 'Games start on the console only.',
      )
      return
    }
    setMode('launching')
    const saved = update({ place: { shelf, game: g.id } })
    try {
      const { exit } = await native.custom.launcher.launch({ titleId: g.id, ownTitleId: titleId })
      // The game starts as soon as this app is gone; otherwise it is in front already.
      if (exit) {
        // Closing would cut these short. They may be waiting behind an artwork
        // look-up, so not for ever.
        const patience = new Promise((done) => setTimeout(done, 3000))
        await Promise.race([Promise.all([saved, startIsOver()]), patience])
        await native.app.exit()
      } else setMode('shelf')
    } catch (e) {
      setMode('shelf')
      const missing = (e as { code?: string }).code === 'ENOLAUNCHER'
      toast({
        title: `${g.title} did not start`,
        description: missing
          ? 'Start your payload loader (port 9021) or websrv, then try again.'
          : e instanceof Error
            ? e.message
            : String(e),
        variant: 'destructive',
        duration: 8000,
      })
    }
  }

  const change = (g: Game, next: Edit) => {
    edit(g, next)
    setAsSystem(null)
    if (next.hidden && !settings.showHidden) {
      setMode('shelf')
      toast(`${g.title} is hidden. Settings can show hidden games again.`)
      return
    }
    // Follow the game to the shelf it belongs on now.
    if (
      'system' in next &&
      shelf !== 'all' &&
      shelf !== 'recent' &&
      !shelf.startsWith('collection-')
    ) {
      setPlace({ shelf: next.system ?? g.detected.system, game: g.id })
    } else {
      setPlace({ shelf, game: g.id })
    }
  }

  /** Opens something about the game in focus, and holds on to that game. */
  const about = useRef<string>(undefined)
  const open = (next: 'panel' | 'details' | 'sort') => {
    if (!game) return
    about.current = game.id
    setPlace({ shelf, game: game.id })
    setMode(next)
  }
  // The list may change behind it. Nothing is ever done to the game that comes instead.
  const gone = ['panel', 'details', 'sort'].includes(mode) && game?.id !== about.current
  useEffect(() => {
    if (!gone) return
    setAsSystem(null)
    setMode('shelf')
  }, [gone])

  // Wherever the focus is: on the cases, or on the buttons beside them.
  const idle = mode === 'shelf'
  const resetTimer = useInactivity(idle && game ? look.idle : 0, () => setMode('ambient'))
  usePadButton('r2', () => {
    if (idle && game) setMode('ambient')
  })
  usePadButton('l2', () => {
    if (idle) open('details')
  })
  usePadButton('l1', () => idle && switchShelf(-1))
  usePadButton('r1', () => idle && switchShelf(1))
  usePadButton('square', () => {
    if (idle) {
      save(cycleView(preferences, shelf))
      shelfRef.current?.focus()
    }
  })
  usePadButton('triangle', () => {
    if (idle) void router.navigate({ to: '/tabs' })
  })
  const order = preferences.sorting[shelf] ?? 'Default'
  usePadButton('touchpad', () => {
    if (idle && shelf !== 'recent') open('sort')
  })
  usePadButton('options', () => idle && open('panel'))

  const onKey = (e: NativeEvent<KeyPayload>) => {
    const { button, phase } = e.nativeEvent
    if (phase !== 'down' || !idle || !game) return
    if (button === 'down' && !browsing) {
      e.preventDefault()
      e.stopPropagation()
      open('details')
      return
    }
    const next = navigate(layout, at.current, onShelf.length, button)
    if (next !== at.current) goTo(next)
  }

  const playLabel = (g: Game) => (isTile(g.system) ? 'Open' : 'Play Game')
  const hints: HintItem[] = game
    ? [
        ...(canPlay(game)
          ? [{ button: 'cross' as const, label: isTile(game.system) ? 'Open' : 'Play' }]
          : []),
        { button: 'options', label: 'Options' },
      ]
    : []

  if (game)
    hints.push(
      { button: browsing ? 'l2' : 'down', label: 'Details' },
      { button: 'r2', label: 'Cinema' },
    )
  if (game && shelf !== 'recent')
    hints.unshift({
      button: 'touchpad',
      label: order === 'Default' ? 'Sort' : `Sort · ${sortLabels[order]}`,
    })
  hints.unshift(
    { button: 'square', label: 'Change view' },
    { button: 'triangle', label: 'Customise tabs' },
  )
  return (
    <View
      className="flex-1"
      onKey={resetTimer}
      onBack={(e) => {
        if (!idle) return
        e.preventDefault()
        e.stopPropagation()
        shelfRef.current?.focus()
      }}
    >
      {three ? (
        <StageView onReady={() => setStarted(true)} />
      ) : plain ? (
        <FlatShelf games={shown} index={index} lifted={mode === 'panel'} />
      ) : null}
      {look.label && selectedCase && game && mode !== 'panel' ? (
        <View
          testID="case-label"
          className="absolute w-[1060px] items-start justify-end"
          style={{
            left: selectedCase.left,
            top: 120,
            // Leave room for a taller neighbour when the selected box is landscape.
            height: Math.min(...places.map((place) => place.top)) - 120 - 28,
          }}
        >
          {/* Dark, to be read on any picture. */}
          <View className="max-w-[1060px] flex-row items-center gap-4 rounded-lg bg-black/55 p-2 pr-6">
            <SystemBadge id={game.system} />
            <Text numberOfLines={1} className="max-w-[840px] text-lg font-normal text-white">
              {game.title}
            </Text>
          </View>
        </View>
      ) : null}
      <TopBar
        clock={look.clock}
        shelves={layoutReady ? shelves : []}
        current={shelf}
        names={tabNames(settings.tabNames, preferences)}
        onSearch={() => idle && void router.navigate({ to: '/search' })}
        onProfile={() => idle && void router.navigate({ to: '/profile' })}
        onSettings={() => idle && void router.navigate({ to: '/settings' })}
      />
      <View className="flex-1">
        {!browsing && game && mode !== 'panel' ? (
          <GameInfo
            clearColumn={clearColumn}
            showStats={look.stats}
            description={look.description}
            game={game}
            details={[
              game.installed || !onConsole ? '' : 'Not installed',
              game.hidden ? 'Hidden' : '',
            ]
              .filter(Boolean)
              .join('  ·  ')}
            play={mode === 'launching' ? 'Starting…' : canPlay(game) ? playLabel(game) : undefined}
            onPlay={() => void play(game)}
            onMore={() => idle && open('panel')}
          />
        ) : null}
        {game ? null : (
          <Text testID="empty" className="px-[96px] pt-[160px] text-2xl font-light text-ps-text">
            {!ready
              ? 'Looking for your games…'
              : shelf === 'recent'
                ? 'Recently played games will appear here.'
                : shelf.startsWith('collection-')
                  ? 'Choose a game in All games, then open Options → Collections to add it.'
                  : shelf === 'media'
                    ? 'Media apps and homebrew installed on this console show here.'
                    : 'Nothing on this shelf yet. Install a game, or add some to games.json.'}
          </Text>
        )}
        {/* The cases. They are a picture behind everything; this takes their input. */}
        <Pressable
          ref={shelfRef}
          testID="shelf"
          nextFocusUp={browsing && index >= dimensions[layout].columns ? shelfRef : undefined}
          nextFocusDown={browsing ? shelfRef : undefined}
          nextFocusLeft={shelfRef}
          nextFocusRight={shelfRef}
          autoFocus
          className={
            browsing
              ? 'absolute bottom-0 left-0 right-0 top-0'
              : clearColumn
                ? 'absolute bottom-0 left-0 right-0 top-[640px]'
                : 'absolute bottom-0 left-0 right-0 top-[420px]'
          }
          onKey={onKey}
          onPress={() => {
            if (game && idle) void play(game)
          }}
          onBack={(e) => {
            if (mode !== 'launching') return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          {({ focused }) =>
            browsing && game ? (
              <LibraryView
                showStats={look.stats}
                description={look.description}
                games={shown}
                index={index}
                layout={layout}
                focused={focused}
              />
            ) : null
          }
        </Pressable>
      </View>
      <View className="h-[96px] flex-row justify-end px-[96px]">
        {shelf === 'recent' && !onConsole ? (
          <Text className="mr-8 self-center text-xs text-white/80">Sample history</Text>
        ) : null}
        {look.hints && idle ? <Controls items={hints} /> : null}
      </View>
      {mode === 'sort' && !gone ? (
        <SortMenu
          anchor={shelfRef}
          name={shelfName(shelf, tabNames(settings.tabNames, preferences))}
          current={order}
          sample={!onConsole}
          select={(next) => {
            if (game) setPlace({ shelf, game: game.id })
            if (order !== next)
              save({ ...preferences, sorting: { ...preferences.sorting, [shelf]: next } })
            setMode('shelf')
          }}
          close={() => setMode('shelf')}
        />
      ) : null}
      {mode === 'ambient' && game ? (
        <Idle
          reduced={settings.reducedMotion}
          game={game}
          clock={look.clock}
          anchor={shelfRef}
          close={() => setMode('shelf')}
        />
      ) : null}
      {mode === 'details' && game && !gone ? (
        <Details
          key={game.id}
          game={game}
          games={games}
          anchor={shelfRef}
          canPlay={canPlay(game)}
          close={() => setMode('shelf')}
          play={() => {
            setMode('shelf')
            void play(game)
          }}
          choose={(other) => {
            setPlace({ shelf: 'all', game: other.id })
            setMode('shelf')
          }}
        />
      ) : null}
      {mode === 'panel' && game && !gone ? (
        <GamePanel
          game={game}
          onDetails={() => open('details')}
          coverKey={settings.steamGridDbKey}
          online={online}
          pinned={preferences.pinned.includes(game.id)}
          onPin={() => {
            const pinned = preferences.pinned.includes(game.id)
            setPlace({ shelf, game: game.id })
            save({
              ...preferences,
              pinned: pinned
                ? preferences.pinned.filter((id) => id !== game.id)
                : [...preferences.pinned, game.id],
            })
            setMode('shelf')
            toast(pinned ? 'Unpinned from the front.' : 'Pinned to the front of your tabs.')
          }}
          canPlay={canPlay(game)}
          returnFocusTo={shelfRef}
          onClose={() => setMode('shelf')}
          onPlay={() => {
            setMode('shelf')
            void play(game)
          }}
          onEdit={(next) => change(game, next)}
          onPreview={setAsSystem}
        />
      ) : null}
    </View>
  )
}
