import { fs } from '@prosperokit/native/server'
import type { z } from 'zod'

/** Reads a JSON file from the app's own storage; anything missing or damaged gives `fallback`. */
export async function readJson<T>(path: string, schema: z.ZodType<T>, fallback: T): Promise<T> {
  try {
    if (!(await fs.exists({ path }))) return fallback
    const parsed = schema.safeParse(JSON.parse(await fs.readFile({ path, encoding: 'utf8' })))
    return parsed.success ? parsed.data : fallback
  } catch {
    return fallback
  }
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  await fs.writeFile({ path, data: JSON.stringify(value, null, 2) })
}
