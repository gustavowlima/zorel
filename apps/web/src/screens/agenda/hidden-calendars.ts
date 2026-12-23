// The calendars this computer hides from the week ("primary" or a secondary calendar's key); the account keeps them all.
import { useState } from "react"
import { read, write } from "../../platform/local-store"

const KEY = "zorel.agendaHiddenCalendars"

export function useHiddenCalendars() {
  const [hidden, setHidden] = useState<readonly string[]>(() => {
    try { return JSON.parse(read(KEY) ?? "[]") as string[] } catch { return [] }
  })
  const toggle = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]
    setHidden(next)
    write(KEY, JSON.stringify(next))
  }
  return { hidden, toggle, isHidden: (item: { calendarKey?: string | undefined }) => hidden.includes(item.calendarKey ?? "primary") }
}
