import texts from './descriptions.json'
import { gameKey, withoutEdition } from './titles'

/** What a game is about, in our own words. */
export interface Description {
  /** One line, short enough for the home screen. */
  about: string
  /** Two or three sentences, for a page about the game. */
  story: string
}

const byKey = new Map(
  Object.entries(texts as unknown as Record<string, [string, string]>).map(
    ([title, [about, story]]): [string, Description] => [gameKey(title), { about, story }],
  ),
)

/** `undefined` for a game nobody has written about: better no text than an empty phrase. */
export function describeGame(title: string): Description | undefined {
  const key = gameKey(title)
  return byKey.get(key) ?? byKey.get(withoutEdition(key))
}
