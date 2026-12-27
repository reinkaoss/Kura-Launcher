import * as native from '@prosperokit/native/client'
import { useEffect } from 'react'

/** The console's own sounds, by what they are for: see `native/shelf/src/sound.rs`. */
export type Cue = 'move' | 'edge' | 'tab' | 'enter' | 'menu' | 'back'

/** A new focus so soon after a direction was pressed was moved there by it. */
const STEERED_MS = 250
const DIRECTIONS = new Set(['up', 'down', 'left', 'right'])

/** Whether the native code was told to make any sound: before that it is not called. */
let on = false
/** When a direction was last pressed, or repeated because it is held, and nothing came of it yet. */
let steered = 0

/** One press makes one sound: the first that it is given. */
const SAME_PRESS_MS = 30
let last = Number.NEGATIVE_INFINITY

/** Plays one of the console's own sounds, if they are switched on and could be read. */
export function cue(name: Cue): void {
  steered = 0
  if (Date.now() - last < SAME_PRESS_MS) return
  last = Date.now()
  if (on) native.custom.sound.play({ name }).catch(() => {})
}

/** Makes the sound for what the framework reports. All pages have theirs from here. */
function hear(type: string, payload: unknown): void {
  if (type === 'key') {
    const { button = '', phase } = (payload ?? {}) as { button?: string; phase?: string }
    if (phase === 'down') steered = DIRECTIONS.has(button) ? Date.now() : 0
  } else if (type === 'focus') {
    if (Date.now() - steered < STEERED_MS) cue('move')
  } else if (type === 'press') cue('enter')
  else if (type === 'back') cue('back')
}

type Dispatch = (id: number, type: string, payload?: unknown) => void

/**
 * Listens to everything the framework tells the interface: a new focus, a press, Back. It has
 * no event of its own for that, and asking each button would leave some out. Call it once.
 */
export function listenForCues(): void {
  const framework = globalThis as { __pk_dispatch?: Dispatch }
  const dispatch = framework.__pk_dispatch
  if (!dispatch) return
  framework.__pk_dispatch = (id, type, payload) => {
    hear(type, payload)
    dispatch(id, type, payload)
  }
}

/**
 * Tells the native code what may be heard. The first time it reads the sounds of the console.
 * It is not used at all before there is anything to hear.
 */
export async function setSounds(what = { effects: false, music: false }): Promise<void> {
  const before = on
  on = what.effects || what.music
  if (!on && !before) return
  try {
    await native.custom.sound.set(what)
    // The game in focus may have been waiting for this.
    if (resting) playMusic(resting)
  } catch (e) {
    on = false
    console.warn('sounds:', e)
  }
}

/** The game that has been in focus for a while. */
let resting: string | null = null

function playMusic(titleId: string | null): void {
  resting = titleId
  if (on) native.custom.sound.music({ titleId }).catch(() => {})
}

/** How long a game must stay in focus before its music starts. */
const REST_MS = 600
/** How often to look whether the console's own screens are in front. */
const AWAY_MS = 500

/**
 * The PS button brings the home screen to the front, or the control centre, and this app goes
 * on behind it. The console takes the controller away meanwhile.
 */
const isAway = () =>
  native.pad.state().then(
    ({ intercepted }) => intercepted,
    () => false,
  )

/** Plays the music of this installed game after a moment; what played before fades at once. */
export function useMusic(titleId: string | undefined): void {
  useEffect(() => {
    if (!titleId) return
    let left = false
    let timer = setTimeout(() => {
      playMusic(titleId)
      timer = setInterval(async () => {
        if (!on) return
        const wanted = (await isAway()) ? null : titleId
        if (!left && wanted !== resting) playMusic(wanted)
      }, AWAY_MS)
    }, REST_MS)
    return () => {
      left = true
      clearTimeout(timer)
      if (resting) playMusic(null)
    }
  }, [titleId])
}

/** How often to look whether the native code has read the sounds. */
const LOOK_MS = 200

/** Resolves once the interface sounds were read, or could not be. */
export async function soundsRead(): Promise<void> {
  let effects = 'loading'
  while (effects === 'loading') {
    await new Promise((done) => setTimeout(done, LOOK_MS))
    effects = await native.custom.sound.state().then(
      (state) => state.effects,
      () => 'missing',
    )
  }
}
