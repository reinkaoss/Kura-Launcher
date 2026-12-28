import { useEffect, useState } from 'react'

/** The next case is where it belongs after this time, and what is said about it can be read. */
const ARRIVAL_MS = 240

/** False from the moment that `what` changes until its case has arrived. */
export function useArrived(what: string | undefined, reduced: boolean) {
  const [here, setHere] = useState<string>()
  useEffect(() => {
    // Going back at once to the one before is a way to go as well.
    setHere(undefined)
    if (reduced || !what) return
    const timer = setTimeout(() => setHere(what), ARRIVAL_MS)
    return () => clearTimeout(timer)
  }, [what, reduced])
  return reduced || here === what
}
