import { fs } from '@prosperokit/native/server'
import type { z } from 'zod'

/**
 * Reads a JSON file of the player's own making; `fallback` when there is none yet.
 * Rejects when it is there but cannot be read, so that nothing is saved over it. One
 * that is damaged is set aside as `<path>.bad` first, for the same reason.
 */
export async function readJson<T>(path: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  if (!(await fs.exists({ path }))) return fallback
  const text = await fs.readFile({ path, encoding: 'utf8' })
  try {
    return schema.parse(JSON.parse(text))
  } catch (e) {
    console.warn(`files: ${path} is damaged`, e)
    await fs.rename({ from: path, to: `${path}.bad` })
    return fallback
  }
}

/** The same for what can be looked up again: whatever is wrong with it gives `fallback`. */
export async function readCache<T>(path: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  try {
    if (!(await fs.exists({ path }))) return fallback
    return schema.parse(JSON.parse(await fs.readFile({ path, encoding: 'utf8' })))
  } catch {
    return fallback
  }
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  await fs.writeFile({ path, data: JSON.stringify(value, null, 2) })
}

let last: Promise<unknown> = Promise.resolve()

/**
 * Runs `job` after every earlier one, for files that are read, added to and written.
 * The console starts the next server function when one takes over 30 seconds, and
 * the slow one goes on beside it.
 */
export function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const done = last.then(job)
  last = done.catch(() => {})
  return done
}
