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
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useArrived } from '@/components/shelf/arrived'
import { AskCovers } from '@/components/shelf/ask-covers'
import { CoverRow } from '@/components/shelf/cover-row'
import { resizeCase } from '@/components/shelf/density'
import { Details } from '@/components/shelf/details'
import { Dock, type DockItem } from '@/components/shelf/dock'
import { FlatShelf } from '@/components/shelf/flat-shelf'
import { Actions, type Area, fade, GameInfo } from '@/components/shelf/game-info'
import { GamePanel } from '@/components/shelf/game-panel'
import {
  filters,
  lastPlace,
  seen,
  setLastPlace,
  spots,
  useHistory,
  useLocalLibrary,
} from '@/components/shelf/home'
import { Idle, Starting, useInactivity } from '@/components/shelf/idle'
import {
  dimensions,
  emptyText,
  type Filter,
  filterGames,
  gamesForTab,
  homeTabs,
  isCases,
  isFiltered,
  type Layout,
  navigate,
  orderedTabs,
  setEveryView,
  setView,
  sortFor,
  type TabId,
  tabNames,
  viewFor,
} from '@/components/shelf/layout'
import { useLayout } from '@/components/shelf/layout-store'
import { LibraryView } from '@/components/shelf/library-view'
import { Messages } from '@/components/shelf/messages'
import { Notice } from '@/components/shelf/notice'
import { Orbit } from '@/components/shelf/orbit'
import { useUnsafe } from '@/components/shelf/safety'
import { opensAt } from '@/components/shelf/settings-row'
import { SortMenu } from '@/components/shelf/sort-menu'
import { StageView } from '@/components/shelf/stage-view'
import { shelfName, TopBar } from '@/components/shelf/top-bar'
import { ViewPanel } from '@/components/shelf/view-panel'
import { dismissToast, toast, useMessages, useToastsBesidePanel } from '@/components/ui/toast'
import type { Edit, Game } from '@/lib/games'
import { useNewestHome } from '@/lib/home'
import { leave, readyToLeave, stay } from '@/lib/leave'
import { useHeroes, useLogos, useOnline, useScenes, useSettings } from '@/lib/library'
import { useSafeStart } from '@/lib/safe-start'
import { cue, useMusic } from '@/lib/sounds'
import { stage, toShelf } from '@/lib/stage'
import { isTile, type SystemId } from '@/lib/systems'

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

/** `panel`: the Options of the game in focus are open. `ask`: whether to look for covers. */
type Mode =
  | 'ask'
  | 'sort'
  | 'view'
  | 'messages'
  | 'details'
  | 'ambient'
  | 'shelf'
  | 'panel'
  | 'launching'
  | 'closing'

/** The cases stand beside these. */
const PANELS: Mode[] = ['panel', 'sort', 'messages', 'view']

/** Said in place of what Cross does, while nothing else may be done. */
const BUSY: Partial<Record<Mode, string>> = { launching: 'Starting…', closing: 'Closing…' }

/** Pictures are looked for this many games ahead, before they are in focus. */
const AHEAD = 7

/** Held this many steps, the d-pad moves this many games at a time. */
const HELD = 8
const STRIDE = 3
/** Repeats of a button that is held come closer together than this. The first takes 350 ms. */
const REPEAT_MS = 500

const ACTIONS = { Showcase: 'middle', Bookshelf: 'right', Disc: 'under' } as const

// Each is said once each time the app is started.
let failureTold = false
let listTold = false

function ShelfPage() {
  const router = useRouter()
  const client = useQueryClient()
  const { platform, titleId } = useAppInfo()
  const { ready: settingsReady } = useSettings()
  const { games, ready, from, asking, askAgain, settings, update, edit, preview } =
    useLocalLibrary()
  const [place, setPlace] = useState(lastPlace)
  const [mode, setMode] = useState<Mode>('shelf')
  const aside = PANELS.includes(mode)
  useToastsBesidePanel(aside)
  /** The view that is looked at in the panel for it, before it is chosen. */
  const [trying, setTrying] = useState<Layout>()
  /** The panel for sorting comes back from the one for the views. */
  const [sawViews, setSawViews] = useState(false)
  const [asSystem, setAsSystem] = useState<SystemId | null>(null)
  const [started, setStarted] = useState(false)
  const [area, setArea] = useState<Area>('cases')
  const shelfRef = useRef<NativeHandle | null>(null)
  const dockRef = useRef<NativeHandle | null>(null)
  const bellRef = useRef<NativeHandle | null>(null)

  // Not while a game starts: that is sent to the same loader. So a game waits for it instead.
  const homeFirst = useNewestHome(ready && !BUSY[mode])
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
  const layout = trying ?? viewFor(preferences, shelf)
  const orbit = layout === 'Orbit'
  const browsing = !isCases(layout) && !orbit
  const view = isCases(layout) ? layout : 'Showcase'
  const onTab = useMemo(
    () => gamesForTab(games, shelf, preferences, history),
    [games, shelf, preferences, history],
  )
  const [filter, setFilter] = useState<Filter>(filters[shelf] ?? {})
  /** The game that is open: it does not go away when it no longer fits the filter. */
  const about = useRef<string>(undefined)
  const kept =
    mode === 'panel' || mode === 'details' || mode === 'launching' ? about.current : undefined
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
    !settings.cases3d || failed
      ? null
      : !games.length
        ? false
        : browsing || orbit
          ? 'pictures'
          : 'shelf'
  const { allowed, late } = useSafeStart(canStart ? use : undefined, useUnsafe())
  const three = allowed && isCases(layout)
  const plain = canStart && isCases(layout) && !three && (use === null || late)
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
  const density = three ? preferences.density : 'Standard'
  const cases = useMemo(
    () =>
      shown.map((g) => {
        const item = toShelf(g, logos)
        return { ...item, case: resizeCase(item.case, density) }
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
  // In a grid or a list there is no case on its way.
  const arrived = useArrived(
    game && `${layout} ${game.id}`,
    settings.reducedMotion || plain || browsing,
  )
  // A disc comes out of its case over the picture of its game, whatever the others have there.
  const pictures = view === 'Disc' || preferences.backdrop === 'Game picture'
  // Nothing flows where it cannot be seen, and nothing at all once the page is left.
  const flow =
    !pictures &&
    preferences.backdrop === 'Moving light' &&
    mode !== 'details' &&
    mode !== 'ambient' &&
    mode !== 'launching'
  useEffect(() => {
    if (!drawing) return
    stage.do('behind', { pictures, flow })
    return () => stage.do('behind', { pictures, flow: false })
  }, [drawing, pictures, flow])
  // Before the games: an empty shelf takes the view on at once.
  useEffect(() => {
    if (drawing) stage.do('view', { name: view })
  }, [drawing, view])
  useEffect(() => {
    if (drawing) stage.do('aside', { on: aside })
  }, [drawing, aside])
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
  // Asked once, ever: it is off until someone wants it, and nothing else would tell them.
  const bare =
    (from === 'console' || (platform !== 'ps5' && from !== undefined)) &&
    !settings.onlineArt &&
    !settings.artTold &&
    games.length > 0 &&
    games.every((g) => !g.cover || isTile(g.system) || g.cover === g.icon)
  useEffect(() => {
    if (bare && mode === 'shelf' && area === 'cases') setMode('ask')
  }, [bare, mode, area])
  const answerCovers = (yes: boolean) => {
    setMode('shelf')
    void update({ artTold: true, ...(yes && { onlineArt: true }) }).then((saved) => {
      if (yes && saved)
        toast({
          title: 'Looking for covers',
          description: 'They appear one after the other. The first time takes a few minutes.',
          duration: 8000,
        })
    })
  }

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
  const [watched, setWatched] = useState<string>()
  const heard = (mode === 'ambient' && games.find((g) => g.id === watched)) || game
  useMusic(heard?.installed && !BUSY[mode] ? heard.id : undefined)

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

  /** The tab to find a game on: this one, unless it is not a game of this tab. */
  const tabOf = (g: Game): TabId => (onTab.some((other) => other.id === g.id) ? shelf : 'all')

  const [starts, setStarts] = useState<{ game: Game; atOnce: boolean }>()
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
    about.current = g.id
    setStarts({ game: g, atOnce: reduced || mode === 'ambient' || mode === 'details' })
    setMode('launching')
    try {
      // Where this app is the home screen, the program for that must be there before the game: it
      // is told of the game, and brings this app back after it.
      await homeFirst()
      // Before the game is asked for: websrv closes this app before it answers, and the helper
      // waits for it.
      await readyToLeave(client, () => update({ place: { shelf: tabOf(g), game: g.id } }))
      const { exit } = await native.custom.launcher.launch({
        titleId: g.id,
        ownTitleId: titleId,
        // The console changes from this app to a game by itself. An app may stay open beside this
        // one, which then waits for its own end in vain.
        quick: !isTile(g.system),
      })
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
  /** On to another game, which Back then goes to as well. */
  const show = (other: Game) => {
    about.current = other.id
    before.current = 'shelf'
    const next = tabOf(other)
    if (next !== shelf && game) spots[shelf] = game.id
    // A filter that leaves it out would send Back to another game.
    if (!filterGames([other], filters[next] ?? {}, preferences).length) filters[next] = {}
    setFilter(filters[next] ?? {})
    setPlace({ shelf: next, game: other.id })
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
    if (!idle || !game) return
    cue('enter')
    setMode('ambient')
  })
  usePadButton('l1', () => idle && switchShelf(-1))
  usePadButton('r1', () => idle && switchShelf(1))
  usePadButton('square', () => idle && open('details'))
  usePadButton('triangle', () => {
    if (!idle) return
    cue('menu')
    setSawViews(false)
    setMode('sort')
  })
  usePadButton('touchpad', () => {
    if (idle) (area === 'cases' ? dockRef : shelfRef).current?.focus()
  })
  // What was played last is always in that order.
  const order = shelf === 'recent' ? undefined : sortFor(preferences, shelf)
  const sortable = onTab.length > 1 || isFiltered(filter)
  usePadButton('options', () => idle && open('panel'))

  const { columns } = dimensions[layout]
  /** Below it is the row at the bottom, where Down leads. On the shelf it opens the details. */
  const lastRow =
    browsing && Math.floor(index / columns) >= Math.floor((onShelf.length - 1) / columns)
  const held = useRef({ button: '', times: 0, last: 0 })
  /** Where the ring turns. With two games both ways lead to the other one. */
  const [way, setWay] = useState(1)
  const onKey = (e: NativeEvent<KeyPayload>) => {
    const { button, phase } = e.nativeEvent
    // From here on it is another press, however soon that comes.
    if (phase !== 'down') held.current = { button, times: 0, last: 0 }
    if (phase !== 'down' || !idle) return
    const now = Date.now()
    const again = button === held.current.button && now - held.current.last < REPEAT_MS
    held.current = { button, times: again ? held.current.times + 1 : 0, last: now }
    const updown = button === 'up' || button === 'down'
    if (updown && (orbit || (game && button === 'down' && !browsing))) {
      e.preventDefault()
      e.stopPropagation()
      // Still held, it is meant for what was there before: another tab, or the menu.
      if (again) return
      if (orbit) switchShelf(button === 'up' ? -1 : 1)
      else open('details')
      return
    }
    if (!game) return
    const steps = isCases(layout) && held.current.times > HELD ? STRIDE : 1
    let next = at.current
    for (let i = 0; i < steps; i++) next = navigate(layout, next, onShelf.length, button)
    if (next !== at.current) {
      cue('move')
      setWay(button === 'left' ? -1 : 1)
      goTo(next)
    }
    // Whoever holds it wants the end of the list, not what is below it.
    else if (lastRow && button === 'down' && held.current.times === 0) dockRef.current?.focus()
    else if (!browsing && (button === 'left' || button === 'right') && held.current.times === 0)
      cue('edge')
  }

  // What Cross does to the game in focus.
  const verb = game && isTile(game.system) ? 'Open' : 'Play'
  const missing = onConsole && game !== undefined && !game.installed
  /** The console may still say that there are games. */
  const looking = !ready || (onConsole && asking && games.length === 0)
  /** Nothing to show, because the console did not say what is installed. */
  const unread = onConsole && !game && ready && from === 'nowhere' && games.length === 0
  /** There are games, but the filter leaves none of them. */
  const none = !game && onTab.length > 0
  const notes = game
    ? [preferences.progress[game.id], game.hidden && 'Hidden'].filter((n) => typeof n === 'string')
    : []

  const leaveView = (next?: typeof preferences) => {
    if (next) save(next)
    setTrying(undefined)
    setMode('shelf')
  }

  const messages = useMessages()
  const news = messages.some((m) => m.at.getTime() > seen.at)
  /** Also when it closes: some may have come while it was open. */
  const closeMessages = () => {
    seen.at = Date.now()
    setMode('shelf')
  }
  const openMessages = () => {
    seen.at = Date.now()
    setMode('messages')
  }
  const goHome = (next: TabId) => {
    openTab(next, true)
    shelfRef.current?.focus()
  }
  const settingsAt = (row: string) => {
    opensAt.row = row
    void router.navigate({ to: '/settings' })
  }
  const dock: DockItem[] = [
    { id: 'home', label: 'Home', onPress: () => goHome('all') },
    ...(shelves.includes('recent')
      ? [
          {
            id: 'recent' as const,
            label: shelfName('recent', settings.tabNames),
            onPress: () => goHome('recent'),
          },
        ]
      : []),
    { id: 'search', label: 'Search', onPress: () => void router.navigate({ to: '/search' }) },
    { id: 'messages', label: 'Messages', dot: news, onPress: openMessages },
    ...(game
      ? [{ id: 'cinema' as const, label: 'Cinema', onPress: () => setMode('ambient') }]
      : []),
    { id: 'tabs', label: 'Customise tabs', onPress: () => void router.navigate({ to: '/tabs' }) },
    {
      id: 'online',
      label: `Online artwork: ${online ? 'on' : 'off'}`,
      off: !online,
      onPress: () => settingsAt('onlineArt'),
    },
    {
      id: 'settings',
      label: 'Settings',
      onPress: () => void router.navigate({ to: '/settings' }),
    },
    { id: 'profile', label: 'Profile', onPress: () => void router.navigate({ to: '/profile' }) },
    { id: 'power', label: 'Close this app', onPress: () => void close() },
  ]
  // The other views have no case to hold up beside the panel, so one is drawn for them.
  const beside = browsing && mode === 'panel'
  /** Said where the games are not all to be seen, or some of them are left out. */
  const count = isFiltered(filter)
    ? `${onShelf.length} of ${onTab.length} games`
    : browsing && onShelf.length > 5
      ? `${index + 1} of ${onShelf.length}`
      : undefined
  const samples = !onConsole && game && !isTile(game.system) && (look.stats || shelf === 'recent')
  const { reducedMotion: reduced } = settings
  const covered = mode === 'ambient' || mode === 'details'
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
      {orbit ? (
        <Orbit
          tab={shelves.indexOf(shelf)}
          games={shown}
          index={index}
          way={way}
          pictures={pictures}
          aside={aside}
          reduced={reduced}
        />
      ) : three ? (
        <StageView onReady={() => setStarted(true)} />
      ) : plain || beside ? (
        <FlatShelf games={shown} index={index} view={view} aside={aside} pictures={pictures} />
      ) : null}
      {/* A panel stands on its right half, and is dark enough to hide it. */}
      <View className={fade(!covered, reduced)}>
        <TopBar
          clock={look.clock}
          hints={look.hints}
          shelves={layoutReady ? shelves : []}
          current={shelf}
          names={tabNames(settings.tabNames, preferences)}
          orbit={orbit}
          unread={news}
          count={count}
        />
      </View>
      <View className="flex-1">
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
          nextFocusUp={shelfRef}
          nextFocusDown={game || orbit ? shelfRef : dockRef}
          nextFocusLeft={shelfRef}
          nextFocusRight={shelfRef}
          autoFocus
          className="absolute bottom-0 left-0 right-0 top-0"
          onFocus={() => {
            // Up leads here from the menu, and may still be held.
            if (area === 'dock') held.current = { button: 'up', times: 0, last: Date.now() }
            setArea('cases')
          }}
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
                focused={focused || mode === 'view'}
                absent={onConsole}
              />
            ) : null
          }
        </Pressable>
      </View>
      {/* The last row of covers ends above it. */}
      <View className="h-[96px]" />
      {layoutReady && game && !covered ? (
        <>
          {beside ? null : (
            <GameInfo
              game={game}
              view={orbit ? 'Orbit' : browsing ? 'Grid' : view}
              // The buttons of the menu stand where the text is beside them, and a panel does.
              shown={
                arrived &&
                !((orbit || browsing || view === 'Bookshelf') && idle && area === 'dock') &&
                !(view === 'Disc' && aside)
              }
              aside={aside}
              reduced={reduced}
              logo={look.logos}
              showStats={look.stats}
              description={look.description}
              notes={notes}
            />
          )}
          {view === 'Disc' ? (
            <CoverRow
              key={shelf}
              games={shown}
              index={index}
              // The menu takes its place.
              shown={!(idle && area === 'dock')}
              aside={aside}
              reduced={reduced}
            />
          ) : null}
          <Actions
            shown={!aside && area === 'cases'}
            reduced={reduced}
            place={orbit ? 'orbit' : browsing ? 'low' : ACTIONS[view]}
            hints={look.hints}
            play={missing || !canPlay(game) ? undefined : verb}
            missing={missing}
            busy={BUSY[mode]}
          />
        </>
      ) : null}
      {idle || mode === 'messages' ? (
        <Dock
          items={dock}
          first={dockRef}
          messages={bellRef}
          up={shelfRef}
          shown={idle && area === 'dock'}
          reduced={reduced}
          onFocus={() => setArea('dock')}
        />
      ) : null}
      {!onConsole && idle && area === 'cases' ? (
        <Text
          className={`absolute bottom-[10px] text-[18px] text-white/70 ${
            browsing ? 'left-[96px]' : 'left-0 right-0 text-center'
          }`}
        >
          Keyboard only · Q / E for tabs · Arrows to move{samples ? '  ·  Sample stats' : ''}
        </Text>
      ) : null}
      {mode === 'messages' ? <Messages anchor={bellRef} close={closeMessages} /> : null}
      {mode === 'ask' ? (
        <AskCovers anchor={shelfRef} preview={!onConsole} answer={answerCovers} />
      ) : null}
      {mode === 'sort' ? (
        <SortMenu
          anchor={shelfRef}
          name={shelfName(shelf, tabNames(settings.tabNames, preferences))}
          games={onTab}
          preferences={preferences}
          sort={order}
          filter={filter}
          sample={!onConsole}
          view={layout}
          again={sawViews}
          sortable={sortable}
          onView={() => setMode('view')}
          onSort={(next) => {
            if (game) setPlace({ shelf, game: game.id })
            if (order !== next)
              save({ ...preferences, sorting: { ...preferences.sorting, [shelf]: next } })
          }}
          onFilter={narrow}
          close={() => setMode('shelf')}
        />
      ) : null}
      {mode === 'view' ? (
        <ViewPanel
          anchor={shelfRef}
          name={shelfName(shelf, tabNames(settings.tabNames, preferences))}
          view={layout}
          onTry={setTrying}
          onUse={(next) => leaveView(setView(preferences, shelf, next))}
          onEvery={(next) => leaveView(setEveryView(preferences, next))}
          close={() => {
            setTrying(undefined)
            setSawViews(true)
            setMode('sort')
          }}
        />
      ) : null}
      {mode === 'launching' && starts ? <Starting {...starts} /> : null}
      {mode === 'ambient' && game ? (
        <Idle
          reduced={settings.reducedMotion}
          game={game}
          games={games}
          clock={look.clock}
          anchor={shelfRef}
          close={() => setMode('shelf')}
          canPlay={canPlay}
          onShow={setWatched}
          play={(other) => {
            show(other)
            setMode('shelf')
            void play(other)
          }}
          details={(other) => {
            show(other)
            setMode('details')
          }}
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
          choose={show}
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
