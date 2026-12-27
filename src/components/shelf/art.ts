import * as native from '@prosperokit/native/client'
import type { ImageProps } from '@prosperokit/react'
import { useEffect, useSyncExternalStore } from 'react'
import { useSettings } from '@/lib/library'
import { pictureRead, startMarked } from '@/lib/safe-start'
import { stage } from '@/lib/stage'
import type { Part } from '@/native-modules'

/**
 * What is known of each picture. The engine tells only once that a picture has loaded,
 * or that it cannot be read, however many times and wherever it is shown. So whoever
 * shows one passes that on to all the others.
 */
interface Art {
  /** Width over height, once it has loaded. */
  ratio?: number
  failed?: boolean
  /** The native code could not read it, so the engine cannot either. */
  refused?: boolean
  /** Shown, and gone again before the engine told anything. It does not tell that again. */
  missed?: boolean
}

type Loaded = Parameters<NonNullable<ImageProps['onLoad']>>[0]

const known = new Map<string, Art>()
const parts = new Map<string, Part | null | 'asked'>()
const listeners = new Set<() => void>()
const NOTHING: Art = {}

const isTold = ({ ratio, failed }: Art) => ratio !== undefined || failed === true

function tell() {
  for (const listener of listeners) listener()
}

function learn(source: string, art: Art) {
  known.set(source, { ...known.get(source), ...art })
  tell()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** For one `<Image>`: what is known of its picture, and the events to give it. */
export function useArt(source: string | undefined) {
  const get = () => (source && known.get(source)) || NOTHING
  const art = useSyncExternalStore(subscribe, get, get)
  useEffect(
    () => () => {
      // Told to all: another view may show it by now, and wait for what was told to this one.
      if (source && !isTold(known.get(source) ?? NOTHING)) learn(source, { missed: true })
    },
    [source],
  )
  const late = art.missed === true && !isTold(art)
  return {
    ratio: art.ratio,
    failed: art.failed || (late && art.refused),
    /** The engine may have told already, while nobody listened. `usePart` can still find out. */
    late,
    events: {
      onLoad: ({ nativeEvent: { width, height } }: Loaded) => {
        if (source && width && height) learn(source, { ratio: width / height })
      },
      onError: () => {
        if (source) learn(source, { failed: true })
      },
    },
  }
}

let preparing = false
let prepared = false

async function prepare() {
  if (preparing) return
  preparing = true
  await startMarked()
  await native.custom.shelf.ready().catch(() => {})
  prepared = true
  tell()
}

/**
 * The part of a saved picture to show, once it is known: of a logo without its clear
 * margin, of a cover what a case with a sheet of this `shape` has of it. `null` when it
 * cannot be told: for a picture that was not saved, and without 3D cases, as no native
 * code looks at any picture then.
 */
export function usePart(source: string | undefined, shape?: number): Part | null | undefined {
  const { cases3d } = useSettings().settings
  const broken = useSyncExternalStore(stage.subscribe, () => stage.failed)
  const ready = useSyncExternalStore(subscribe, () => prepared)
  const key = `${source} ${shape?.toFixed(3) ?? ''}`
  const part = useSyncExternalStore(subscribe, () => parts.get(key))
  const may = cases3d && !broken && source !== undefined && !/^https?:/.test(source)
  useEffect(() => {
    if (!may || parts.has(key)) return
    if (!ready) {
      void prepare()
      return
    }
    parts.set(key, 'asked')
    // Each time: 3D cases may have been off, and are being started anew.
    startMarked()
      .then(() => native.custom.shelf.part({ uri: source, shape }))
      .then(
        (found) => {
          pictureRead()
          parts.set(key, found)
          learn(source, { ratio: found.ratio })
        },
        () => {
          parts.set(key, null)
          learn(source, { refused: true })
        },
      )
  }, [source, shape, key, may, ready])
  if (part && part !== 'asked') return part
  return may && part !== null ? undefined : null
}
