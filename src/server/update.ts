import { createServerFn } from '@tanstack/react-start'
import { http } from './gate'

/** GitHub's own answer to "which is the newest release". */
export const LATEST = 'https://api.github.com/repos/reinkaoss/Kura-Launcher/releases/latest'

/** Short: the console runs one server function at a time, and this one is the least urgent. */
const ANSWER_MS = 4000

/**
 * The answer, or an error once `ANSWER_MS` have gone by. The console counts the time it is given
 * for each step of a request by itself (finding the address, connecting, sending, every read),
 * so the request alone could keep everything else waiting for several times as long.
 */
async function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, failed) => {
    timer = setTimeout(() => failed(new Error('GitHub did not answer in time')), ANSWER_MS)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The newest release, as `1.2.3`, or null when that is not known: going online is switched off
 * (the gate refuses then), GitHub does not answer in time, or there is no release of that name.
 * It only asks. Nothing is downloaded and nothing is installed, and it never throws.
 */
export async function newestRelease(): Promise<string | null> {
  try {
    const res = await inTime(
      http.request({
        url: LATEST,
        // GitHub answers nobody who does not say what is asking.
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ProsperoKit/1.0' },
        timeoutMs: ANSWER_MS,
      }),
    )
    if (res.status !== 200) return null
    const tag: unknown = JSON.parse(new TextDecoder().decode(res.body)).tag_name
    return typeof tag === 'string' && /^v?\d+\.\d+\.\d+$/.test(tag) ? tag.replace(/^v/, '') : null
  } catch {
    return null
  }
}

export const latestRelease = createServerFn({ method: 'GET' }).handler(newestRelease)
