import { useState } from "react"
import { loadRecents, saveRecent } from "./recents"

/** The recent custom colours of `kind` and the setter that remembers one (the list comes back at once). */
export const useRecents = (kind: string): [string[], (hex: string) => void] => {
  const [list, setList] = useState(() => loadRecents(kind))
  return [list, (hex) => setList(saveRecent(kind, hex))]
}
