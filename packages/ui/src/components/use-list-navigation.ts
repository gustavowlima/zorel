import { type KeyboardEvent, useRef } from "react"

/** The index a navigation key moves to over a list; `labels[i]` is null for a row that cannot be picked. -1: no change. */
export const stepIndex = (key: string, at: number, labels: readonly (string | null)[]): number => {
  const open = labels.flatMap((label, i) => (label === null ? [] : [i]))
  if (open.length === 0) return -1
  const here = open.indexOf(at)
  if (key === "ArrowDown") return open[(here + 1) % open.length]!
  if (key === "ArrowUp") return open[(here <= 0 ? open.length : here) - 1]!
  if (key === "Home") return open[0]!
  if (key === "End") return open.at(-1)!
  return -1
}

/** The first row after `at` (wrapping) whose label starts with what was typed; -1 when none does. */
export const matchTyped = (typed: string, at: number, labels: readonly (string | null)[]): number => {
  const q = typed.toLowerCase()
  const order = labels.map((_, i) => (at + 1 + i) % labels.length)
  return order.find((i) => labels[i]?.toLowerCase().startsWith(q)) ?? -1
}

const TYPED_RESET_MS = 600

export interface ListNavigation {
  labels: readonly (string | null)[]
  active: number
  onActive: (index: number) => void
}

/** Arrows, Home, End and type-ahead over a list whose active row the owner holds. Returns the key handler. */
export function useListNavigation({ labels, active, onActive }: ListNavigation) {
  const typed = useRef({ text: "", at: 0 })
  return (event: KeyboardEvent): boolean => {
    let next = stepIndex(event.key, active, labels)
    if (next < 0 && event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      typed.current = { text: now - typed.current.at > TYPED_RESET_MS ? event.key : typed.current.text + event.key, at: now }
      next = matchTyped(typed.current.text, typed.current.text.length > 1 ? active - 1 : active, labels)
    }
    if (next < 0) return false
    event.preventDefault()
    onActive(next)
    return true
  }
}
