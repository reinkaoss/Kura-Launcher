import '@prosperokit/native'
import type { CaseView } from './components/shelf/layout'
import type { Cue } from './lib/sounds'
import type { CaseShape } from './lib/systems'

/** One case on the shelf. Pictures are bundled files, `data://` files or URLs. */
export interface ShelfGame {
  id: string
  title: string
  case: CaseShape
  /** Printed on the front; without one the title is. */
  cover?: string
  /** That is a picture and no scan of a box, even where it has the shape of one. */
  art?: boolean
  /** The console's logo, for the spine and for the strip above a cover that is no scan of a box. */
  logo?: string
  /** The game's own logo, for the spine. Its title stands there without one. */
  wordmark?: string
  /** Fills the screen behind the cases while this game is in focus. */
  hero?: string
  /** The game's logo is part of that picture. */
  titled?: boolean
}

/** A place in a picture, in parts of its size. */
export interface Place {
  left: number
  top: number
  width: number
  height: number
}

/** The part of a picture to show, and what else there is to know about it. */
export interface Part extends Place {
  /** Width over height of the whole picture. */
  ratio: number
  /** Where a logo has black lettering, which is lost on a dark page, and nothing else. */
  black: Place[]
  /** It has too much of that in between the rest of it. */
  mixed: boolean
}

declare module '@prosperokit/native' {
  /** Implemented in `native/shelf` (Rust). */
  interface CustomModules {
    /** The shelf of 3D cases. Commands take effect in the next pictures `present` shows. */
    shelf: {
      /** Must finish before an `<Image>` shows `uri`. */
      start(args: { width: number; height: number }): Promise<{ uri: string }>
      /**
       * Shows the newest picture. Call again for as long as it answers `moving` or `flowing`,
       * where only the light behind the cases moves.
       * `stalled`: a picture has been owed for seconds, so the shelf is stuck.
       */
      present(args: { light: boolean }): Promise<{
        moving: boolean
        flowing?: boolean
        stalled?: boolean
      }>
      show(args: { games: ShelfGame[]; focus: number }): Promise<void>
      focus(args: { index: number }): Promise<void>
      /** Turns one view into the other; at once while the shelf is empty. */
      view(args: { name: CaseView }): Promise<void>
      /** Moves the cases over for a panel on the right, or back. */
      aside(args: { on: boolean }): Promise<void>
      /** What is behind them: the picture of each game, or light, which may flow. */
      behind(args: { pictures: boolean; flow: boolean }): Promise<void>
      motion(args: { reduced: boolean }): Promise<void>
      /** What the last moving frame took. */
      stats(): Promise<{ ms: number; threads: number }>
      /** Must finish before the first `part`. */
      ready(): Promise<void>
      /**
       * The part of a saved picture to show: of a logo where something is drawn; of a cover,
       * for a sheet of this `shape` (width over height), what a case has of it.
       */
      part(args: { uri: string; shape?: number }): Promise<Part>
      /** Whoever is signed in, by the console's own number; `null` when it does not say. */
      user(): Promise<{ id: number | null }>
      /** The console's own address in the home network; `null` while it has none. */
      address(): Promise<{ ip: string | null }>
      /** This PNG as a JPEG that is no smaller than the size given, and less than twice that. */
      smaller(args: { png: Uint8Array; width: number; height: number }): Promise<Uint8Array>
    }
    /** The console's own sounds. All of it returns at once, and none of it fails for want of them. */
    sound: {
      /** What may be heard. Reads the interface sounds the first time. */
      set(args: { effects: boolean; music: boolean }): Promise<void>
      play(args: { name: Cue }): Promise<void>
      /** Fades to the music of this title, or to silence. */
      music(args: { titleId: string | null }): Promise<void>
      /** `missing`: the interface sounds could not be read, and `why` that was. */
      state(): Promise<{ effects: 'off' | 'loading' | 'ready' | 'missing'; why: string | null }>
    }
    /** The program that opens this app by itself, `native/shelf/launcher/home.c`. */
    home: {
      /** `off`: it is not running. `on`: it opens this app. `stay`: and brings it back after the PS button. */
      state(): Promise<{ mode: 'off' | 'on' | 'stay' }>
      /** Sends it to the console's payload loader, tells it, or ends it. Kept for the next restart. */
      set(args: {
        mode: 'off' | 'on' | 'stay'
        ownTitleId: string
      }): Promise<{ mode: 'off' | 'on' | 'stay' }>
      /** Replaces one that runs and is older than the one in this app. Never sends it where none runs. */
      renew(args: { ownTitleId: string }): Promise<{ renewed: boolean }>
    }
    launcher: {
      /**
       * Asks the console to start a title. `exit`: it starts once this app has closed. `quick`: the
       * console may close this app for it before there is any answer.
       */
      launch(args: {
        titleId: string
        ownTitleId: string
        quick: boolean
      }): Promise<{ exit: boolean }>
    }
  }
}
