// Looking again while something finishes elsewhere (a sign-in in the browser): reload every `every` ms while `active`,
// until `done` or `tries` reloads; then `onStop` once, so the caller can stop waiting.
import { useEffect, useRef } from "react"

export function usePollUntil(active: boolean, reload: () => void, done: boolean, onStop: () => void = () => {}, every = 2000, tries = 150) {
  const stop = useRef(onStop)
  stop.current = onStop
  useEffect(() => {
    if (active && done) stop.current()
  }, [active, done])
  useEffect(() => {
    if (!active || done) return
    let n = 0
    const timer = setInterval(() => {
      reload()
      n += 1
      if (n >= tries) {
        clearInterval(timer)
        stop.current()
      }
    }, every)
    return () => clearInterval(timer)
  }, [active, done, reload, every, tries])
}
