import { createServerFn } from '@tanstack/react-start'
import { http } from './gate'

/** GitHub's own answer to "which is the newest release". */
export const LATEST = 'https://api.github.com/repos/reinkaoss/Kura-Launcher/releases/latest'

/** Short: the console runs one server function at a time, and this one is the least urgent. */
const ANSWER_MS = 4000

/**
 * The newest release, as `1.2.3`, or null when that is not known: going online is switched off
 * (the gate refuses then), GitHub does not answer in time, or there is no release of that name.
 * It only asks. Nothing is downloaded and nothing is installed, and it never throws.
 */
export async function newestRelease(): Promise<string | null> {
  try {
    const res = await http.request({
      url: LATEST,
      // GitHub answers nobody who does not say what is asking.
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ProsperoKit/1.0' },
      timeoutMs: ANSWER_MS,
    })
    if (res.status !== 200) return null
    const tag: unknown = JSON.parse(new TextDecoder().decode(res.body)).tag_name
    return typeof tag === 'string' && /^v?\d+\.\d+\.\d+$/.test(tag) ? tag.replace(/^v/, '') : null
  } catch {
    return null
  }
}

export const latestRelease = createServerFn({ method: 'GET' }).handler(newestRelease)
