import '@prosperokit/native'
import type { CaseShape } from './lib/systems'

/** One case on the shelf. Pictures are bundled files, `data://` files or URLs. */
export interface ShelfGame {
  id: string
  title: string
  case: CaseShape
  /** Printed on the front; without one the title is. */
  cover?: string
  /** The console's logo, for the strip above a cover that is no scan of a box. */
  logo?: string
  /** Fills the screen behind the cases while this game is in focus. */
  hero?: string
}

declare module '@prosperokit/native' {
  /** Implemented in `native/shelf` (Rust). */
  interface CustomModules {
    /** The shelf of 3D cases. Commands take effect in the next pictures `present` shows. */
    shelf: {
      /** Must finish before an `<Image>` shows `uri`. */
      start(args: { width: number; height: number }): Promise<{ uri: string }>
      /**
       * Shows the newest picture. Call again for as long as it answers `moving`.
       * `stalled`: a picture has been owed for seconds, so the shelf is stuck.
       */
      present(args: { light: boolean }): Promise<{ moving: boolean; stalled?: boolean }>
      show(args: { games: ShelfGame[]; focus: number }): Promise<void>
      focus(args: { index: number }): Promise<void>
      /** Holds the case in focus beside a panel on the right, alone, or puts it back. */
      lift(args: { on: boolean }): Promise<void>
      motion(args: { reduced: boolean }): Promise<void>
      /** What the last moving frame took. */
      stats(): Promise<{ ms: number; threads: number }>
      /** Whoever is signed in, by the console's own number; `null` when it does not say. */
      user(): Promise<{ id: number | null }>
    }
    launcher: {
      /** Asks the console to start a title. `exit`: it starts once this app has closed. */
      launch(args: { titleId: string; ownTitleId: string }): Promise<{ exit: boolean }>
    }
  }
}
