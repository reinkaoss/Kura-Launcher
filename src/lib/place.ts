import type { ShelfId } from './games'

/** Where the shelf stands: the tab, and the game in focus on it. */
export interface Place {
  shelf: ShelfId
  game?: string
}

// Kept while another page is open.
let place: Place | undefined

export const lastPlace = (): Place | undefined => place

/** The shelf opens here the next time it is shown. */
export function setLastPlace(next: Place): void {
  place = next
}
