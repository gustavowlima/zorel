// Small shared hooks: Copy's "Copied" moment and a ticking clock.
import { useEffect, useState } from "react"

// Copies text; `copied` reads true for 1.2s after, for the button's "Copied" state.
export function useCopy() {
  const [copied, setCopied] = useState(false)
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      },
      (e: unknown) => console.warn("[copy] failed", e)
    )
  return { copied, copy }
}

// The time, re-rendering every `ms` while mounted (live elapsed times, the week's now line).
export function useNow(ms: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}
