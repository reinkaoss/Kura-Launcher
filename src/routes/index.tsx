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
import { caseScale, resizeCase } from '@/components/shelf/density'
import { Details } from '@/components/shelf/details'
import { FlatShelf, flatPlaces } from '@/components/shelf/flat-shelf'
import { FocusMark } from '@/components/shelf/focus-mark'
import { type Area, GameInfo } from '@/components/shelf/game-info'
import { GamePanel } from '@/components/shelf/game-panel'
import {
  filters,
  lastPlace,
  setLastPlace,
  spots,
  useHistory,
  useLocalLibrary,
} from '@/components/shelf/home'
import { Idle, useInactivity } from '@/components/shelf/idle'
import {
  changeView,
  dimensions,
  emptyText,
  type Filter,
  filterGames,
  gamesForTab,
  homeTabs,
  isFiltered,
  navigate,
  orderedTabs,
  sortFor,
  tabNames,
  viewFor,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { LibraryView } from '@/components/shelf/library-view'
import { Notice } from '@/components/shelf/notice'
import { SortButton, SortMenu } from '@/components/shelf/sort-menu'
import { StageView } from '@/components/shelf/stage-view'
import { SystemBadge } from '@/components/shelf/system-badge'
import { shelfName, TopBar } from '@/components/shelf/top-bar'
import { toast, useToastsBesidePanel } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { useHeroes, useLogos, useOnline, useSettings } from '@/lib/library'
import { startIsOver, useSafeStart } from '@/lib/safe-start'
import { stage, toShelf } from '@/lib/stage'
import { isTile, type SystemId } from '@/lib/systems'
import { textWidth } from '@/lib/titles'

export const Route = createFileRoute('/')({ component: ShelfPage })

/** `panel`: the case in focus is held beside the Options panel. */
type Mode = 'sort' | 'details' | 'ambient' | 'shelf' | 'panel' | 'launching'

/** How many games fit on the screen: their pictures are looked for before they are in focus. */
const AHEAD = 7

/** What the title above the case in focus takes besides its letters. */
const LABEL = 200

/** Held this many steps, the d-pad moves this many games at a time. */
const HELD = 8
const STRIDE = 3
/** Repeats of a button that is held come closer together than this. */
const REPEAT_MS = 200

// Each is said once each time the app is started.
let failureTold = false
let listTold = false

// Let the cases glide, then finish the native blend before revealing both titles.
// The renderer exposes a motion switch, but no backdrop-ready event.
function useShelfTransition(id: string | undefined, reduced: boolean) {
  const [shown, setShown] = useState<string>()
  useEffect(() => {
    if (!id) {
      setShown(undefined)
      return
    }
    stage.do('motion', { reduced })
    if (reduced) {
      setShown(id)
      return
    }
    // A quick A → B → A must still wait for A's picture again.
    setShown(undefined)
    let reveal: ReturnType<typeof setTimeout> | undefined
    const settle = setTimeout(() => {
      stage.do('motion', { reduced: true })
      reveal = setTimeout(() => {
        stage.do('motion', { reduced: false })
        setShown(id)
      }, 50)
    }, 180)
    return () => {
      clearTimeout(settle)
      clearTimeout(reveal)
    }
  }, [id, reduced])
  return !!id && !reduced && shown !== id
}

function ShelfPage() {
  const router = useRouter()
  const { platform, titleId } = useAppInfo()
  const { ready: settingsReady } = useSettings()
  const { games, ready, from, asking, askAgain, settings, update, edit, preview } =
    useLocalLibrary()
  const [place, setPlace] = useState(lastPlace)
  const [mode, setMode] = useState<Mode>('shelf')
  useToastsBesidePanel(mode === 'panel' || mode === 'sort')
  const [asSystem, setAsSystem] = useState<SystemId | null>(null)
  const [started, setStarted] = useState(false)
  const [area, setArea] = useState<Area>('cases')
  const shelfRef = useRef<NativeHandle | null>(null)
  const sortRef = useRef<NativeHandle | null>(null)
  const firstButton = useRef<NativeHandle | null>(null)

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
  const onTab = useMemo(
    () => gamesForTab(games, shelf, preferences, history),
    [games, shelf, preferences, history],
  )
  const [filter, setFilter] = useState<Filter>(filters[shelf] ?? {})
  /** The game that is open: it does not go away when it no longer fits the filter. */
  const about = useRef<string>(undefined)
  const kept = mode === 'panel' || mode === 'details' ? about.current : undefined
  const onShelf = useMemo(
    () => filterGames(onTab, filter, preferences, kept),
    [onTab, filter, preferences, kept],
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
  // Once a game is shown it is held on to: the list may still change around it, and Cross
  // must start the game that was read a moment ago.
  const loose = ready && found < 0 && game !== undefined && (from !== undefined || !wanted?.game)
  useEffect(() => {
    if (loose && game) setPlace({ shelf, game: game.id })
  }, [loose, shelf, game])

  // ── 3D or plain ───────────────────────────────────────────────────────────
  // The 3D shelf is native code. It runs only when it is switched on, did not
  // take the app down the last time it was started, and is still answering.
  const canStart = settingsReady && layoutReady
  const failed = useSyncExternalStore(stage.subscribe, () => stage.failed)
  // The other views only have it look at pictures, which is guarded just the same.
  const mayUse = canStart && settings.cases3d && !failed
  const allowed = useSafeStart(mayUse ? (browsing ? 'pictures' : 'shelf') : null, () => {
    update({ cases3d: false })
    toast({
      title: '3D cases are turned off',
      description:
        'This app closed while starting them last time. You can turn them on again in Settings.',
      duration: 10000,
    })
  })
  const three = allowed && !browsing
  const plain = canStart && !browsing && (!settings.cases3d || Boolean(failed))
  const drawing = started && three
  useEffect(() => {
    if (three) return
    setStarted(false)
  }, [three])
  useEffect(() => {
    if (!failed || failureTold) return
    failureTold = true
    toast({
      title: '3D cases stopped working',
      description: 'This is the flat shelf. 3D cases come back the next time you open this app.',
      duration: 10000,
    })
  }, [failed])

  // ── the shelf ─────────────────────────────────────────────────────────────
  // The same list while the focus moves along it, or all of it would be sent each time.
  const tried = asSystem ? game?.id : undefined
  const shown = useMemo(
    () =>
      asSystem && tried ? onShelf.map((g) => (g.id === tried ? preview(g, asSystem) : g)) : onShelf,
    [onShelf, asSystem, tried, preview],
  )
  // Mirror the projection for the label and focus mark. The flat fallback uses original sizes.
  const density = three ? preferences.density : 'Standard'

  const places = browsing ? [] : flatPlaces(shown, index)
  const busyColumn = places.some((p) => p.left + p.width > 1140)
  const selected = places[0]
  const selectedCase =
    selected && game
      ? {
          ...selected,
          width: Math.round(selected.width * caseScale(selected.height / selected.scale, density)),
        }
      : undefined
  // Those that the title above the one in focus stands over: its logo, its name, its edges.
  const reach = LABEL + (game ? Math.min(840, textWidth(game.title, 28)) : 0)
  const under = places.filter((p) => p.focus || p.left < (selectedCase?.left ?? 0) + reach)
  const cases = useMemo(
    () =>
      shown.map((g) => {
        const item = toShelf(g, logos)
        return { ...item, case: resizeCase(item.case, density) }
      }),
    [shown, logos, density],
  )
  useEffect(() => {
    stage.light = settings.lightBar
  }, [settings.lightBar])
  const changing = useShelfTransition(drawing ? game?.id : undefined, settings.reducedMotion)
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
    // With nothing at all to show, the page itself says so.
    if (platform !== 'ps5' || !from || from === 'console' || listTold || !games.length) return
    listTold = true
    toast({
      title: 'Your installed games could not be read',
      description:
        from === 'saved'
          ? 'These are the games from last time. Is ShadowMountPlus running?'
          : 'Start ShadowMountPlus 1.7 or newer, then open this app again.',
      duration: 8000,
    })
  }, [platform, from, games.length])
  // Said once, ever: it is off until someone wants it, and nothing else would tell them.
  const bare =
    platform === 'ps5' &&
    from === 'console' &&
    !settings.onlineArt &&
    !settings.artTold &&
    games.length > 0 &&
    games.every((g) => !g.cover || isTile(g.system) || g.cover === g.icon)
  useEffect(() => {
    if (!bare) return
    void update({ artTold: true })
    toast({
      title: 'Covers and logos can be looked up',
      description: 'Turn on “Look for artwork online” in Settings.',
      duration: 10000,
    })
  }, [bare, update])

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
    if (game) spots[shelf] = game.id
    const narrowed = filters[next] ?? {}
    const there = filterGames(gamesForTab(games, next, preferences, history), narrowed, preferences)
    // Where that tab was left; else the game in focus, when it is on the next one too. What
    // was played last stands first on its tab, and is what that one is opened for.
    const same = next === 'recent' ? undefined : game?.id
    const target =
      there.find((g) => g.id === spots[next]) ?? there.find((g) => g.id === same) ?? there[0]
    at.current = target ? there.indexOf(target) : 0
    setFilter(narrowed)
    setPlace({ shelf: next, game: target?.id })
  }

  const onConsole = platform === 'ps5'
  // The desktop preview has no console to check for installed games.
  const canPlay = (g: Game) => settings.launching && (g.installed || !onConsole)

  const play = async (g: Game) => {
    if (mode === 'launching') return
    // There is nothing to start, but there is something to read.
    if (onConsole && !g.installed) return open('details')
    if (!settings.launching) {
      toast({
        title: `${g.title} was not started`,
        description: 'Turn on “Start games from this app” in Settings.',
      })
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
      console.error('launch:', e)
      const missing = (e as { code?: string }).code === 'ENOLAUNCHER'
      toast({
        title: `${g.title} did not start`,
        description: missing
          ? 'Start your payload loader (port 9021) or websrv, then try again.'
          : 'The console refused to open it. Try it from the home screen of the console.',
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
      toast({
        title: `${g.title} is hidden`,
        description: 'Turn on “Show hidden games” in Settings to get it back.',
      })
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

  const narrow = (next: Filter) => {
    filters[shelf] = next
    setFilter(next)
  }

  /** Where Back goes from the page of a game: it can be opened from its Options too. */
  const before = useRef<Mode>('shelf')
  /** Opens something about the game in focus, and holds on to that game. */
  const open = (next: 'panel' | 'details') => {
    if (!game) return
    about.current = game.id
    before.current = mode === 'panel' ? 'panel' : 'shelf'
    setPlace({ shelf, game: game.id })
    setMode(next)
  }
  // The list may change behind it. Nothing is ever done to the game that comes instead.
  const gone = ['panel', 'details'].includes(mode) && game?.id !== about.current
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
      save(changeView(preferences, shelf))
      shelfRef.current?.focus()
    }
  })
  usePadButton('triangle', () => {
    if (idle) void router.navigate({ to: '/tabs' })
  })
  // What was played last is always in that order.
  const order = shelf === 'recent' ? undefined : sortFor(preferences, shelf)
  const sortable = onTab.length > 1 || isFiltered(filter)
  usePadButton('touchpad', () => {
    if (idle && sortable) setMode('sort')
  })
  usePadButton('options', () => idle && open('panel'))

  const held = useRef({ times: 0, last: 0 })
  const onKey = (e: NativeEvent<KeyPayload>) => {
    const { button, phase } = e.nativeEvent
    if (phase !== 'down') held.current.times = 0
    if (phase !== 'down' || !idle || !game) return
    const now = Date.now()
    const again = now - held.current.last < REPEAT_MS
    held.current = { times: again ? held.current.times + 1 : 0, last: now }
    if (button === 'down' && !browsing) {
      e.preventDefault()
      e.stopPropagation()
      open('details')
      return
    }
    const steps = !browsing && held.current.times > HELD ? STRIDE : 1
    let next = at.current
    for (let i = 0; i < steps; i++) next = navigate(layout, next, onShelf.length, button)
    if (next !== at.current) goTo(next)
  }

  // What Cross does to the game in focus, and how the button for it says so.
  const [verb, playLabel] = game && isTile(game.system) ? ['Open', 'Open'] : ['Play', 'Play Game']
  const missing = onConsole && game !== undefined && !game.installed
  /** Nothing to show, because the console did not say what is installed. */
  const unread = onConsole && !game && ready && from === 'nowhere' && games.length === 0
  /** There are games, but the filter leaves none of them. */
  const none = !game && onTab.length > 0
  // What the buttons do from where the focus is, the most used first.
  const hints: HintItem[] = []
  if (area !== 'cases' && game) {
    hints.push(
      {
        button: 'cross',
        label: area === 'more' ? 'Options' : area === 'play' ? verb : 'Select',
      },
      { button: 'circle', label: 'Back' },
    )
  } else if (game) {
    if (missing) hints.push({ button: 'cross', label: 'Details' })
    else if (canPlay(game)) hints.push({ button: 'cross', label: verb })
    hints.push({ button: 'options', label: 'Options' })
    if (!missing) hints.push({ button: browsing ? 'l2' : 'down', label: 'Details' })
    hints.push({ button: 'r2', label: 'Cinema' }, { button: 'square', label: 'View' })
    if (sortable) hints.push({ button: 'touchpad', label: 'Sort / filter' })
    hints.push({ button: 'triangle', label: 'Edit tabs' })
  } else {
    if (unread && !asking) hints.push({ button: 'cross', label: 'Try again' })
    else if (none) hints.push({ button: 'cross', label: 'Clear filter' })
    hints.push({ button: 'triangle', label: 'Edit tabs' })
  }
  // From the cases to the buttons beside them, and from the first row to the one above it.
  const above = !browsing
    ? game && firstButton
    : index >= dimensions[layout].columns
      ? shelfRef
      : sortable
        ? sortRef
        : undefined
  // The other views have no case to hold up beside the panel, so one is drawn for them.
  const beside = browsing && mode === 'panel'
  const samples = !onConsole && game && !isTile(game.system) && (look.stats || shelf === 'recent')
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
      ) : plain || beside ? (
        <FlatShelf games={shown} index={index} lifted={mode === 'panel'} />
      ) : null}
      {!browsing && idle && selectedCase && preferences.dimming !== 'Light' ? (
        <View
          testID="shelf-shade"
          className="absolute bottom-0 right-0 top-0"
          style={{
            left: selectedCase.left + selectedCase.width,
            backgroundGradient: {
              angle: 90,
              stops: [
                { offset: 0, color: '#04091400' },
                {
                  offset: 0.04,
                  color: preferences.dimming === 'Strong' ? '#04091485' : '#04091438',
                },
                { offset: 1, color: preferences.dimming === 'Strong' ? '#04091499' : '#04091444' },
              ],
            },
          }}
        />
      ) : null}
      {!browsing && (idle || mode === 'launching') ? (
        <>
          {/* Fade neighbouring cases into the artwork before the reading column. */}
          <View
            testID="info-shade"
            className="absolute bottom-0 right-0 top-0 w-[1120px]"
            style={{
              backgroundGradient: {
                angle: 90,
                stops: [
                  { offset: 0, color: '#060c1800' },
                  { offset: 0.34, color: busyColumn ? '#060c18df' : '#060c183b' },
                  { offset: 1, color: busyColumn ? '#060c18ed' : '#060c1848' },
                ],
              },
            }}
          />
          <View
            className="absolute left-0 right-0 top-0 h-[520px]"
            style={{
              backgroundGradient: {
                angle: 180,
                stops: [
                  { offset: 0, color: '#050a16ed' },
                  { offset: 0.22, color: '#050a16c0' },
                  { offset: 0.5, color: '#050a164c' },
                  { offset: 0.84, color: '#050a162e' },
                  { offset: 1, color: '#050a1600' },
                ],
              },
            }}
          />
          <View
            className="absolute bottom-0 left-0 right-0 h-[168px]"
            style={{
              backgroundGradient: {
                angle: 180,
                stops: [
                  { offset: 0, color: '#050a1600' },
                  { offset: 0.48, color: '#050a16df' },
                  { offset: 1, color: '#050a16fa' },
                ],
              },
            }}
          />
        </>
      ) : null}
      {idle && area === 'cases' && selectedCase ? (
        <FocusMark
          center={selectedCase.left + selectedCase.width / 2}
          top={956}
          width={Math.min(196, Math.round(selectedCase.width * 0.56))}
        />
      ) : null}
      {!changing && look.label && selectedCase && game && mode !== 'panel' ? (
        <View
          testID="case-label"
          className="absolute w-[1060px] items-start justify-end"
          style={{
            left: selectedCase.left,
            top: 120,
            // Clear of a taller case next to it, if it reaches that far.
            height:
              Math.min(
                ...under.map(
                  (place) =>
                    place.top + place.height * (1 - caseScale(place.height / place.scale, density)),
                ),
              ) -
              120 -
              28,
          }}
        >
          {/* Dark, to be read on any picture. */}
          <View className="max-w-[1060px] flex-row items-center gap-4 rounded-lg bg-black/75 p-2 pr-6">
            <SystemBadge id={game.system} />
            <Text numberOfLines={1} className="max-w-[840px] text-lg font-normal text-white">
              {game.title}
            </Text>
          </View>
        </View>
      ) : null}
      <View
        className={settings.reducedMotion ? undefined : 'transition-all duration-150'}
        // Not behind a panel, which would cut it in half. The artwork has a clock of its own.
        style={{ opacity: ['ambient', 'panel', 'sort'].includes(mode) ? 0 : 1 }}
      >
        <TopBar
          clock={look.clock}
          shelves={layoutReady ? shelves : []}
          current={shelf}
          names={tabNames(settings.tabNames, preferences)}
          onFocus={() => setArea('bar')}
          onSearch={() => idle && void router.navigate({ to: '/search' })}
          onProfile={() => idle && void router.navigate({ to: '/profile' })}
          onSettings={() => idle && void router.navigate({ to: '/settings' })}
        />
      </View>
      <View className="flex-1">
        {!browsing && layoutReady && game && mode !== 'panel' && mode !== 'sort' ? (
          <GameInfo
            changing={changing}
            showStats={look.stats}
            description={look.description}
            game={game}
            details={game.hidden ? 'Hidden' : ''}
            play={mode === 'launching' ? 'Starting…' : canPlay(game) ? playLabel : undefined}
            missing={missing}
            area={area}
            first={firstButton}
            left={sortable ? sortRef : undefined}
            onArea={setArea}
            onPlay={() => void play(game)}
            onMore={() => idle && open('panel')}
          />
        ) : null}
        {game ? null : !ready || (unread && asking) ? (
          <Notice title="Looking for your games…" />
        ) : unread ? (
          <Notice
            title="Your installed games could not be read"
            advice="Start ShadowMountPlus 1.7 or newer, then try again."
            action="Try again"
          />
        ) : none ? (
          <Notice
            title="No matches"
            advice="Nothing on this tab fits the filter."
            action="Clear filter"
          />
        ) : (
          <Notice {...emptyText(shelf)} />
        )}
        {/* The cases. They are a picture behind everything; this takes their input. */}
        <Pressable
          ref={shelfRef}
          testID="shelf"
          nextFocusUp={above}
          nextFocusDown={browsing ? shelfRef : undefined}
          nextFocusLeft={shelfRef}
          nextFocusRight={shelfRef}
          autoFocus
          className={
            browsing
              ? 'absolute bottom-0 left-0 right-0 top-0'
              : 'absolute bottom-0 left-0 right-0 top-[616px]'
          }
          onFocus={() => setArea('cases')}
          onKey={onKey}
          onPress={() => {
            if (game && idle) void play(game)
            else if (unread && !asking) askAgain()
            else if (none && idle) narrow({})
          }}
          onBack={(e) => {
            if (mode !== 'launching') return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          {({ focused }) =>
            browsing && game && !beside ? (
              <LibraryView
                spacing={preferences.spacing}
                reduced={settings.reducedMotion}
                showStats={look.stats}
                description={look.description}
                games={shown}
                index={index}
                layout={layout}
                focused={focused}
                absent={onConsole}
                note={
                  mode === 'launching'
                    ? 'Starting…'
                    : game.hidden
                      ? 'Hidden'
                      : missing
                        ? 'Not installed'
                        : ''
                }
              />
            ) : null
          }
        </Pressable>
        {sortable && (mode === 'shelf' || mode === 'sort') ? (
          <View className="absolute left-[96px] top-[28px]">
            <SortButton
              handle={sortRef}
              sort={order ?? 'Default'}
              filter={filter}
              down={shelfRef}
              right={!browsing && game ? firstButton : sortRef}
              onFocus={() => setArea('sort')}
              onPress={() => idle && setMode('sort')}
            />
          </View>
        ) : null}
      </View>
      <View className="h-[96px] items-center justify-center gap-1 px-[96px]">
        {!onConsole && idle ? (
          <Text className="text-base text-white/95">
            Keyboard only · Q / E for tabs · Arrows to move{samples ? '    ·    Sample stats' : ''}
          </Text>
        ) : null}
        {look.hints && idle ? <Controls items={hints} /> : null}
      </View>
      {mode === 'sort' ? (
        <SortMenu
          anchor={area === 'sort' ? sortRef : shelfRef}
          name={shelfName(shelf, tabNames(settings.tabNames, preferences))}
          games={onTab}
          preferences={preferences}
          sort={order}
          filter={filter}
          sample={!onConsole}
          onSort={(next) => {
            if (game) setPlace({ shelf, game: game.id })
            if (order !== next)
              save({ ...preferences, sorting: { ...preferences.sorting, [shelf]: next } })
          }}
          onFilter={narrow}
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
          close={() => setMode(before.current)}
          play={() => {
            setMode('shelf')
            void play(game)
          }}
          choose={(other) => {
            // On to the page of that one. Back then goes to its case.
            about.current = other.id
            before.current = 'shelf'
            setPlace({
              shelf: onShelf.some((g) => g.id === other.id) ? shelf : 'all',
              game: other.id,
            })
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
            const saved = save({
              ...preferences,
              pinned: pinned
                ? preferences.pinned.filter((id) => id !== game.id)
                : [...preferences.pinned, game.id],
            })
            setMode('shelf')
            if (!saved) return
            toast(pinned ? `${game.title} is no longer pinned.` : `${game.title} now comes first.`)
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
