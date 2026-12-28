import * as native from '@prosperokit/native/client'
import type { ShelfGame } from '../native-modules'
import { isArt } from './box-scans'
import { type Game, isTitled } from './games'
import type { Logos } from './system-logos'
import { system } from './systems'

/** The picture fills the screen: the cases, and what is behind them. */
export const VIEW = { width: 1920, height: 1080 }

/** How long the shelf may take to answer a call. A picture takes milliseconds. */
const PATIENCE_MS = 4000

export function toShelf(game: Game, logos: Logos = {}): ShelfGame {
  return {
    id: game.id,
    title: game.title,
    case: system(game.system).case,
    cover: game.cover,
    art: isArt(game.cover, game.system),
    logo: logos[game.system] ?? undefined,
    wordmark: game.logo,
    hero: game.hero,
    titled: isTitled(game),
  }
}

type Shelf = typeof native.custom.shelf

function within<T>(call: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = () => reject(new Error(`no answer in ${ms} ms`))
    // The time a console spends in rest mode may count. The answer is there soon after.
    let timer = setTimeout(() => {
      timer = setTimeout(late, ms / 8)
    }, ms)
    call.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (e: unknown) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

/**
 * Talks to the shelf. Every command wakes a loop that shows pictures until
 * nothing moves any more, so a shelf at rest costs nothing but the light that
 * may flow behind it.
 *
 * A shelf that throws, stops answering or stops drawing is given up for good:
 * `failed` says why, and the app draws its plain shelf instead.
 */
export class Stage {
  light = true
  failed: string | undefined
  /** Whether it was ever given games to draw. */
  hasGames = false
  /** The newest picture that was asked for. It may still change the controller's light. */
  last: Promise<unknown> = Promise.resolve()
  /**
   * Resolves the first time that games have been drawn, artwork and all, and stand still, or
   * when the shelf is given up.
   */
  readonly drawn: Promise<void>
  #proved = () => {}
  #running = false
  #again = false
  #listeners = new Set<() => void>()

  constructor(
    private readonly shelf: Shelf = native.custom.shelf,
    private readonly patience = PATIENCE_MS,
  ) {
    this.drawn = new Promise((done) => {
      this.#proved = done
    })
  }

  /** For `useSyncExternalStore`: runs `listener` when the shelf fails. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Gives the shelf up. `why` completes "The shelf …". */
  fail(why: string, e?: unknown): void {
    if (this.failed) return
    console.error(`shelf: ${why}`, e ?? '')
    this.failed = why
    this.#proved()
    for (const listener of this.#listeners) listener()
  }

  /** Resolves the picture's address. Call again whenever the picture is shown anew. */
  async start(): Promise<string> {
    try {
      return (await within(this.shelf.start(VIEW), this.patience)).uri
    } catch (e) {
      this.fail('did not start', e)
      throw e
    }
  }

  do<
    K extends Exclude<
      keyof Shelf,
      'start' | 'present' | 'stats' | 'user' | 'address' | 'smaller' | 'ready' | 'part'
    >,
  >(name: K, args: Parameters<Shelf[K]>[0]): void {
    if (this.failed) return
    if ('games' in args && args.games.length > 0) this.hasGames = true
    const run = this.shelf[name] as (a: typeof args) => Promise<void>
    run(args).catch((e: unknown) => this.fail(`${name} was refused`, e))
    this.#again = true
    if (!this.#running) void this.#show()
  }

  async #show(): Promise<void> {
    this.#running = true
    try {
      while (this.#again && !this.failed) {
        for (;;) {
          this.#again = false
          const picture = this.shelf.present({ light: this.light })
          this.last = picture.catch(() => {})
          const { moving, flowing, stalled } = await within(picture, this.patience)
          if (stalled) this.fail('stopped drawing')
          if (this.failed) break
          // What was sent since this one was asked for is not on it yet.
          if (!moving && this.hasGames && !this.#again) this.#proved()
          // Each call is one frame.
          if (!moving && !flowing) break
        }
      }
    } catch (e) {
      this.fail('stopped answering', e)
    } finally {
      this.#running = false
    }
  }
}

export const stage = new Stage()
