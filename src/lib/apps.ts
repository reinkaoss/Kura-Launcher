/**
 * What a PlayStation 5 has on its home screen besides games. The console's list
 * of games leaves these out, so they are listed here. Title IDs and icon folders
 * come from homebrew that reads the same files.
 */
export interface StockApp {
  /** Title ID. */
  id: string
  name: string
  /** The drawing in `src/apps`, shown until the console's own icon is read. */
  art: string
  /** The folder of its icon on the console, under the roots in `server/apps.ts`. */
  icon?: string
  /**
   * A program of its own, which can be started by title ID. The others are
   * screens of the home menu itself.
   */
  starts: boolean
}

export const STOCK_APPS: StockApp[] = [
  {
    id: 'NPXS40047',
    name: 'PlayStation Store',
    art: 'store',
    icon: 'NPXS40047/appdb/default',
    starts: false,
  },
  {
    id: 'NPXS40063',
    name: 'Explore',
    art: 'explore',
    icon: 'NPXS40063/appdb/default',
    starts: false,
  },
  {
    id: 'NPXS40037',
    name: 'PlayStation Plus',
    art: 'plus',
    icon: 'NPXS40037/appdb/default',
    starts: false,
  },
  {
    id: 'NPXS40071',
    name: 'Game Library',
    art: 'library',
    icon: 'NPXS40071/appdb/default',
    starts: false,
  },
  {
    id: 'NPXS40075',
    name: 'Media Gallery',
    art: 'gallery',
    icon: 'NPXS40075/appdb/default',
    starts: false,
  },
  {
    id: 'NPXS40054',
    name: 'Music',
    art: 'music',
    icon: 'NPXS40016/appdb/NPXS40054',
    starts: false,
  },
  { id: 'NPXS40074', name: 'Remote Play', art: 'remote', starts: true },
  { id: 'NPXS40008', name: 'Settings', art: 'settings', starts: false },
]
