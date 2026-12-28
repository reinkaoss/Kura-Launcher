import * as native from '@prosperokit/native/client'
import { useAppInfo } from '@prosperokit/react'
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
/** The clock may be set back while the app is open. */
const isWithin = (ms: number, since: number) => Math.abs(Date.now() - since) < ms

/** One press makes one sound: the first that it is given. */
const SAME_PRESS_MS = 30
let last = Number.NEGATIVE_INFINITY

/** Plays one of the console's own sounds, if they are switched on and could be read. */
export function cue(name: Cue): void {
  steered = 0
  if (isWithin(SAME_PRESS_MS, last)) return
  last = Date.now()
  if (on) native.custom.sound.play({ name }).catch(() => {})
}

/** Makes the sound for what the framework reports. All pages have theirs from here. */
function hear(type: string, payload: unknown): void {
  if (type === 'key') {
    const { button = '', phase } = (payload ?? {}) as { button?: string; phase?: string }
    if (phase !== 'down') return
    away = false
    steered = DIRECTIONS.has(button) ? Date.now() : 0
  } else if (type === 'focus') {
    if (isWithin(STEERED_MS, steered)) cue('move')
  } else if (type === 'press' || type === 'back') {
    away = false
    cue(type === 'press' ? 'enter' : 'back')
  }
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
/**
 * How often to look whether something else is in front. In the desktop window that is only its
 * keyboard, and a scripted run of it waits for ever for an app that has more to do soon.
 */
const AWAY_MS = { ps5: 50, host: 500 }

/**
 * The PS button brings the home screen to the front, or the control centre, and this app goes
 * on behind it. The console takes the controller away meanwhile, but says so only in the few
 * frames a second in which that has news, and not at all once it is switched off. So this
 * stays true until a button is pressed that reaches the app.
 */
let away = false

async function look(): Promise<void> {
  const seen = await native.pad.state().then(
    ({ intercepted }) => intercepted,
    () => false,
  )
  if (seen) away = true
}

/** Plays the music of this installed game after a moment; what played before fades at once. */
export function useMusic(titleId: string | undefined): void {
  const every = AWAY_MS[useAppInfo().platform]
  useEffect(() => {
    if (!titleId) return
    let left = false
    let timer = setTimeout(() => {
      if (!away) playMusic(titleId)
      timer = setInterval(async () => {
        if (!on) return
        await look()
        const wanted = away ? null : titleId
        if (!left && wanted !== resting) playMusic(wanted)
      }, every)
    }, REST_MS)
    return () => {
      left = true
      clearTimeout(timer)
      if (resting) playMusic(null)
    }
  }, [titleId, every])
}

/** How often to look whether the native code has read the sounds. */
const LOOK_MS = 200

/** Resolves once the interface sounds were read, or could not be. */
export async function soundsRead(): Promise<void> {
  let effects = 'loading'
  while (effects === 'loading') {
    await new Promise((done) => setTimeout(done, LOOK_MS))
    const state = await native.custom.sound
      .state()
      .catch((e: unknown) => ({ effects: 'missing', why: String(e) }))
    effects = state.effects
    if (effects === 'missing') console.warn('sounds: none could be read:', state.why)
  }
}
