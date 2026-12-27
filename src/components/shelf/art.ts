import type { ImageProps } from '@prosperokit/react'
import { useSyncExternalStore } from 'react'

/**
 * What is known of each picture. The engine tells only once that a picture has loaded,
 * or that it cannot be read, however many times and wherever it is shown. So whoever
 * shows one passes that on to all the others.
 */
interface Art {
  /** Width over height, once it has loaded. */
  ratio?: number
  failed?: boolean
}

type Loaded = Parameters<NonNullable<ImageProps['onLoad']>>[0]

const known = new Map<string, Art>()
const listeners = new Set<() => void>()
const NOTHING: Art = {}

function learn(source: string, art: Art) {
  known.set(source, art)
  for (const listener of listeners) listener()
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
  return {
    ...art,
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
