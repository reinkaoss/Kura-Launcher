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
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Controls } from '@/components/shelf/controls'
import { caseScale, resizeCase, shelfShade } from '@/components/shelf/density'
import { Details } from '@/components/shelf/details'
import { Dock, type DockItem } from '@/components/shelf/dock'
import { FlatShelf, flatPlaces } from '@/components/shelf/flat-shelf'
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
  type TabId,
  tabNames,
  viewFor,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { LibraryView } from '@/components/shelf/library-view'
import { Messages } from '@/components/shelf/messages'
import { useMovie } from '@/components/shelf/movie'
import { Notice } from '@/components/shelf/notice'
import { useUnsafe } from '@/components/shelf/safety'
import { opensAt } from '@/components/shelf/settings-row'
import { SortButton, SortMenu } from '@/components/shelf/sort-menu'
import { StageView } from '@/components/shelf/stage-view'
import { SystemBadge } from '@/components/shelf/system-badge'
import { shelfName, TopBar } from '@/components/shelf/top-bar'
import { dismissToast, toast, useToastsBesidePanel } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { leave, readyToLeave, stay } from '@/lib/leave'
import { useHeroes, useLogos, useOnline, useScenes, useSettings } from '@/lib/library'
import { useSafeStart } from '@/lib/safe-start'
import { cue, useMusic } from '@/lib/sounds'
import { stage, toShelf } from '@/lib/stage'
import { isTile, type SystemId } from '@/lib/systems'
import { textWidth } from '@/lib/titles'

export const Route = createFileRoute('/')({ component: ShelfPage })

/** The light of the first controller, as the console sets it. */
const PLAYER_ONE = { r: 0, g: 0, b: 64 }

/** Whoever is still here so long after websrv took a game has not started it. */
const WEBSRV_MS = 5000

/** Why a game did not start, by the codes of `native/shelf/src/launcher.rs`. */
const WHY: Record<string, string> = {
  ENOLAUNCHER: 'Neither a payload loader (port 9021) nor websrv is running.',
  ENOCONNECT: 'This app got no connection to your payload loader or to websrv.',
  EHELPER: 'The helper for that did not work with your payload loader.',
}

/** `panel`: the case in focus is held beside the Options panel. */
type Mode =
  | 'sort'
  | 'messages'
  | 'details'
  | 'ambient'
  | 'shelf'
  | 'panel'
  | 'launching'
  | 'closing'

/** Said in place of what Cross does, while nothing else may be done. */
const BUSY: Partial<Record<Mode, string>> = { launching: 'Starting…', closing: 'Closing…' }

/** How many games fit on the screen: their pictures are looked for before they are in focus. */
const AHEAD = 7

/** What the title above the case in focus takes besides its letters. */
const LABEL = 200

/** Held this many steps, the d-pad moves this many games at a time. */
const HELD = 8
const STRIDE = 3
/** Repeats of a button that is held come closer together than this. The first takes 350 ms. */
const REPEAT_MS = 500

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
    if (reduced) {
      setShown(id)
      return
    }
    // A quick A → B → A must still wait for A's picture again.
    setShown(undefined)
    let reveal: ReturnType<typeof setTimeout> | undefined
    let settling = false
    const settle = setTimeout(() => {
      settling = true
      stage.do('motion', { reduced: true })
      reveal = setTimeout(() => {
        settling = false
        stage.do('motion', { reduced: false })
        setShown(id)
      }, 34)
    }, 120)
    return () => {
      clearTimeout(settle)
      clearTimeout(reveal)
      if (settling) stage.do('motion', { reduced: false })
    }
  }, [id, reduced])
  return !!id && !reduced && shown !== id
}

function ShelfPage() {
  const router = useRouter()
  const client = useQueryClient()
  const { platform, titleId } = useAppInfo()
  const { ready: settingsReady } = useSettings()
  const { games, ready, from, asking, askAgain, settings, update, edit, preview } =
    useLocalLibrary()
  const [place, setPlace] = useState(lastPlace)
  const [mode, setMode] = useState<Mode>('shelf')
  useToastsBesidePanel(['panel', 'sort', 'messages'].includes(mode))
  const [asSystem, setAsSystem] = useState<SystemId | null>(null)
  const [started, setStarted] = useState(false)
  const [area, setArea] = useState<Area>('cases')
  const shelfRef = useRef<NativeHandle | null>(null)
  const sortRef = useRef<NativeHandle | null>(null)
  const firstButton = useRef<NativeHandle | null>(null)
  const dockRef = useRef<NativeHandle | null>(null)
  const bellRef = useRef<NativeHandle | null>(null)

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
  useScenes(near)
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
  // The other views only have it look at pictures, which is guarded just the same. An empty
  // shelf would take the guard away before the first game is drawn.
  const use =
    !settings.cases3d || failed ? null : !games.length ? false : browsing ? 'pictures' : 'shelf'
  const { allowed, late } = useSafeStart(canStart ? use : undefined, useUnsafe())
  const three = allowed && !browsing
  const plain = canStart && !browsing && !three && (use === null || late)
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
  // Mirror the projection for the label and shading. The flat fallback uses original sizes.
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
        // Keep the original title metadata for Details, but skip the renderer's
        // wide blur on the shelf. The reading column supplies contrast instead.
        return { ...item, titled: false, case: resizeCase(item.case, density) }
      }),
    [shown, logos, density],
  )
  const lit = drawing && settings.lightBar
  useEffect(() => {
    stage.light = lit
    if (!lit) return
    return () => {
      stage.light = false
      // Else it would keep the colour of the last game, which a picture on its way still gives it.
      void stage.last.then(() => {
        if (!stage.light) native.pad.setLightBar(PLAYER_ONE).catch(() => {})
      })
    }
  }, [lit])
  useEffect(() => {
    if (drawing) stage.do('motion', { reduced: settings.reducedMotion })
  }, [drawing, settings.reducedMotion])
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
    const missing = from === 'saved' || from === 'nowhere'
    if (platform !== 'ps5' || !missing || listTold || !games.length) return
    listTold = true
    toast({
      title: 'Your installed games could not be read',
      description:
        from === 'saved'
          ? 'These are the games from last time. Is ShadowMountPlus running?'
          : 'They appear once ShadowMountPlus 1.7 or newer is running.',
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

  // Also while something about that game is open, but no longer once anything is being started.
  useMusic(game?.installed && !BUSY[mode] ? game.id : undefined)

  /** `start`: at its first game, wherever that tab was left. */
  const openTab = (next: TabId, start = false) => {
    if (game) spots[shelf] = game.id
    const narrowed = filters[next] ?? {}
    const there = filterGames(gamesForTab(games, next, preferences, history), narrowed, preferences)
    // Where that tab was left; else the game in focus, when it is on the next one too. What
    // was played last stands first on its tab, and is what that one is opened for.
    const same = next === 'recent' ? undefined : game?.id
    const left = start
      ? undefined
      : (there.find((g) => g.id === spots[next]) ?? there.find((g) => g.id === same))
    const target = left ?? there[0]
    at.current = target ? there.indexOf(target) : 0
    setFilter(narrowed)
    setPlace({ shelf: next, game: target?.id })
  }
  const switchShelf = (step: number) => {
    const next = shelves[shelves.indexOf(shelf) + step]
    cue(next ? 'tab' : 'edge')
    if (next) openTab(next)
  }

  const onConsole = platform === 'ps5'
  // The desktop preview has no console to check for installed games.
  const canPlay = (g: Game) => settings.launching && (g.installed || !onConsole)

  const play = async (g: Game) => {
    if (mode === 'launching' || mode === 'closing') return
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
    try {
      // First of all: websrv closes this app before it answers, and the helper waits for it.
      await readyToLeave(client, () => update({ place: { shelf, game: g.id } }))
      const { exit } = await native.custom.launcher.launch({ titleId: g.id, ownTitleId: titleId })
      if (exit) {
        // The game starts once this app is gone. Until then nothing else may be started.
        await leave()
        return
      }
      await new Promise((done) => setTimeout(done, WEBSRV_MS))
      throw new Error('websrv did not close this app')
    } catch (e) {
      stay(client)
      setMode('shelf')
      console.error('launch:', e)
      const code = (e as { code?: string }).code ?? ''
      toast({
        title: `${g.title} did not start`,
        description: `${WHY[code] ?? 'The console refused to open it.'} You can start it from the home screen of the console.`,
        variant: 'destructive',
        duration: 8000,
      })
    }
  }

  const close = async () => {
    if (!onConsole) {
      toast({
        title: 'This preview stays open',
        description: 'On the console this app closes, and you are back on its home screen.',
      })
      return
    }
    if (mode === 'launching' || mode === 'closing') return
    setMode('closing')
    let told: string | undefined
    const slow = setTimeout(() => {
      told = toast({ title: 'Saving your changes…', duration: 0 })
    }, 1000)
    try {
      await readyToLeave(client, () => update(game ? { place: { shelf, game: game.id } } : {}))
      await leave()
    } catch (e) {
      stay(client)
      setMode('shelf')
      console.error('close:', e)
      toast({
        title: 'This app did not close',
        description: 'Press the PS button and close it from there.',
        variant: 'destructive',
      })
    } finally {
      clearTimeout(slow)
      if (told) dismissToast(told)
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
    cue(next === 'panel' ? 'menu' : 'enter')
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
  const movie = useMovie(
    game,
    !ready || !settings.movingBackgrounds || settings.reducedMotion || failed
      ? undefined
      : mode === 'ambient'
        ? 'cinema'
        : !idle || browsing
          ? undefined
          : drawing
            ? 'three'
            : plain
              ? 'flat'
              : undefined,
  )
  const resetTimer = useInactivity(idle && game ? look.idle : 0, () => setMode('ambient'))
  usePadButton('r2', () => {
    if (!idle || !game) return
    cue('enter')
    setMode('ambient')
  })
  usePadButton('l2', () => {
    if (idle) open('details')
  })
  usePadButton('l1', () => idle && switchShelf(-1))
  usePadButton('r1', () => idle && switchShelf(1))
  usePadButton('square', () => {
    if (idle) {
      cue('enter')
      save(changeView(preferences, shelf))
      shelfRef.current?.focus()
    }
  })
  usePadButton('triangle', () => {
    if (!idle) return
    cue('enter')
    void router.navigate({ to: '/tabs' })
  })
  // What was played last is always in that order.
  const order = shelf === 'recent' ? undefined : sortFor(preferences, shelf)
  const sortable = onTab.length > 1 || isFiltered(filter)
  usePadButton('touchpad', () => {
    if (!idle || !sortable) return
    cue('menu')
    setMode('sort')
  })
  usePadButton('options', () => idle && open('panel'))

  const { columns } = dimensions[layout]
  /** Below it is the row at the bottom, where Down leads. On the shelf it opens the details. */
  const lastRow =
    browsing && Math.floor(index / columns) >= Math.floor((onShelf.length - 1) / columns)
  const held = useRef({ button: '', times: 0, last: 0 })
  const onKey = (e: NativeEvent<KeyPayload>) => {
    const { button, phase } = e.nativeEvent
    // From here on it is another press, however soon that comes.
    if (phase !== 'down') held.current = { button, times: 0, last: 0 }
    if (phase !== 'down' || !idle || !game) return
    const now = Date.now()
    const again = button === held.current.button && now - held.current.last < REPEAT_MS
    held.current = { button, times: again ? held.current.times + 1 : 0, last: now }
    if (button === 'down' && !browsing) {
      e.preventDefault()
      e.stopPropagation()
      open('details')
      return
    }
    const steps = !browsing && held.current.times > HELD ? STRIDE : 1
    let next = at.current
    for (let i = 0; i < steps; i++) next = navigate(layout, next, onShelf.length, button)
    if (next !== at.current) {
      cue('move')
      goTo(next)
    }
    // Whoever holds it wants the end of the list, not what is below it.
    else if (lastRow && button === 'down' && held.current.times === 0) dockRef.current?.focus()
    else if (!browsing && (button === 'left' || button === 'right') && held.current.times === 0)
      cue('edge')
  }

  // What Cross does to the game in focus, and how the button for it says so.
  const [verb, playLabel] = game && isTile(game.system) ? ['Open', 'Open'] : ['Play', 'Play Game']
  const missing = onConsole && game !== undefined && !game.installed
  /** The console may still say that there are games. */
  const looking = !ready || (onConsole && asking && games.length === 0)
  /** Nothing to show, because the console did not say what is installed. */
  const unread = onConsole && !game && ready && from === 'nowhere' && games.length === 0
  /** There are games, but the filter leaves none of them. */
  const none = !game && onTab.length > 0
  // What the buttons do from where the focus is, the most used first.
  const hints: HintItem[] = []
  /** And those that are about the tab. */
  const tabHints: HintItem[] = []
  if (area !== 'cases') {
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
    tabHints.push(
      { button: 'r2', label: 'Cinema' },
      { button: 'square', label: 'View' },
      { button: 'triangle', label: 'Edit tabs' },
    )
  } else {
    if (unread) hints.push({ button: 'cross', label: 'Try again' })
    else if (none) hints.push({ button: 'cross', label: 'Clear filter' })
    tabHints.push({ button: 'triangle', label: 'Edit tabs' })
  }

  const settingsAt = (row: string) => {
    opensAt.row = row
    void router.navigate({ to: '/settings' })
  }
  const light = settings.cases3d && settings.lightBar
  const dock: DockItem[] = [
    {
      id: 'home',
      label: 'Home',
      onPress: () => {
        openTab('all', true)
        shelfRef.current?.focus()
      },
    },
    ...(shelves.includes('recent')
      ? [
          {
            id: 'recent' as const,
            label: shelfName('recent', settings.tabNames),
            onPress: () => {
              openTab('recent', true)
              shelfRef.current?.focus()
            },
          },
        ]
      : []),
    { id: 'messages', label: 'Messages', onPress: () => setMode('messages') },
    {
      id: 'online',
      label: `Online artwork: ${online ? 'on' : 'off'}`,
      off: !online,
      // A switch that cannot be used does not take the focus: the preview always looks.
      onPress: () => settingsAt(onConsole ? 'onlineArt' : 'cover-key'),
    },
    {
      id: 'controller',
      label: `Controller light: ${light ? 'on' : 'off'}`,
      off: !light,
      onPress: () => settingsAt(settings.cases3d ? 'lightBar' : 'cases3d'),
    },
    { id: 'profile', label: 'Profile', onPress: () => void router.navigate({ to: '/profile' }) },
    { id: 'power', label: 'Close this app', onPress: () => void close() },
  ]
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
        const next = area === 'cases' ? dockRef : shelfRef
        next.current?.focus()
      }}
    >
      {three ? (
        <StageView onReady={() => setStarted(true)} />
      ) : plain || beside ? (
        <FlatShelf movie={idle ? movie : 0} games={shown} index={index} lifted={mode === 'panel'} />
      ) : null}
      {!browsing && (idle || BUSY[mode]) ? (
        <>
          <View
            testID="info-shade"
            className="absolute bottom-0 right-0 top-0"
            style={shelfShade(
              preferences.dimming,
              busyColumn,
              Boolean(game?.titled),
              selectedCase ? selectedCase.left + selectedCase.width : 0,
            )}
          />
          <View
            className="absolute left-0 right-0 top-0 h-[244px]"
            style={{
              backgroundGradient: {
                angle: 180,
                stops: [
                  { offset: 0, color: '#050a16ed' },
                  { offset: 0.42, color: '#050a16ba' },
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
        style={{ opacity: ['ambient', 'panel', 'sort', 'messages'].includes(mode) ? 0 : 1 }}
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
        {!browsing && layoutReady && game && !['panel', 'sort', 'messages'].includes(mode) ? (
          <GameInfo
            changing={changing}
            showStats={look.stats}
            description={look.description}
            game={game}
            details={game.hidden ? 'Hidden' : ''}
            play={BUSY[mode] ?? (canPlay(game) ? playLabel : undefined)}
            missing={missing}
            area={area}
            hint={look.hints && idle && area === 'cases'}
            first={firstButton}
            left={sortable ? sortRef : shelfRef}
            onArea={setArea}
            onPlay={() => void play(game)}
            onMore={() => idle && open('panel')}
          />
        ) : null}
        {game ? null : looking ? (
          <Notice title="Looking for your games…" />
        ) : unread ? (
          <Notice
            title="Your installed games could not be read"
            advice="Start ShadowMountPlus 1.7 or newer, then try again."
            action="Try again"
            focused={area === 'cases'}
          />
        ) : none ? (
          <Notice
            title="No matches"
            advice="Nothing on this tab fits the filter."
            action="Clear filter"
            focused={area === 'cases'}
          />
        ) : (
          <Notice {...emptyText(shelf)} />
        )}
        {/* The cases. They are a picture behind everything; this takes their input. */}
        <Pressable
          ref={shelfRef}
          testID="shelf"
          nextFocusUp={above}
          nextFocusDown={game ? shelfRef : dockRef}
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
            else if (unread) askAgain()
            else if (none && idle) narrow({})
          }}
          onBack={(e) => {
            if (!BUSY[mode]) return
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
                note={BUSY[mode] ?? (game.hidden ? 'Hidden' : missing ? 'Not installed' : '')}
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
              hint={look.hints}
              onFocus={() => setArea('sort')}
              onPress={() => idle && setMode('sort')}
            />
          </View>
        ) : null}
      </View>
      <View className="h-[96px] justify-center gap-1 px-[96px]">
        <View className="flex-row items-center">
          <View className="flex-1">
            {look.hints && idle ? <Controls items={tabHints} /> : null}
          </View>
          {idle || mode === 'messages' ? (
            <Dock
              items={dock}
              first={dockRef}
              messages={bellRef}
              up={shelfRef}
              shown={idle && (look.hints || area === 'dock')}
              hint={area === 'cases'}
              onFocus={() => setArea('dock')}
            />
          ) : null}
          <View className="flex-1 items-end">
            {look.hints && idle ? <Controls items={hints} /> : null}
          </View>
        </View>
        {!onConsole && idle ? (
          <Text className="text-center text-base text-white/95">
            Keyboard only · Q / E for tabs · Arrows to move{samples ? '    ·    Sample stats' : ''}
          </Text>
        ) : null}
      </View>
      {mode === 'messages' ? <Messages anchor={bellRef} close={() => setMode('shelf')} /> : null}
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
          movie={movie}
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
