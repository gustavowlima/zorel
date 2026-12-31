// Undo and redo of the open editor. The editor says what it can do (usePublishHistory) and the header draws the two buttons, in the
// same place for every kind. On a phone, where the header is short and there is no Ctrl+Z, they lead the dock instead (historyGroup).
import { defineMessages } from "../../state/messages"
import { IconButton, Tooltip } from "@zorel/ui"
import { Redo, Undo } from "@zorel/icons"
import { useEffect, useRef, useSyncExternalStore } from "react"
import { Dock } from "./dock"
import { keys } from "./shortcut"

const m = defineMessages({ en: { undo: "Undo", redo: "Redo" }, "pt-BR": { undo: "Desfazer", redo: "Refazer" } })

export interface History { readonly canUndo: boolean; readonly canRedo: boolean; readonly undo: () => void; readonly redo: () => void }

let current: History | null = null
const listeners = new Set<() => void>()
const put = (next: History | null) => {
  current = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener))

/** Offers this editor's history to the header; null offers none (a reader, a sheet inside a document). */
export function usePublishHistory(history: History | null) {
  const latest = useRef(history)
  latest.current = history
  const mine = useRef<History | null>(null)
  const [on, canUndo, canRedo] = [history !== null, history?.canUndo === true, history?.canRedo === true]
  const drop = () => {
    if (mine.current && current === mine.current) put(null)
    mine.current = null
  }
  useEffect(() => {
    if (!on) return drop()
    mine.current = { canUndo, canRedo, undo: () => latest.current?.undo(), redo: () => latest.current?.redo() }
    put(mine.current)
  }, [on, canUndo, canRedo]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => drop, []) // eslint-disable-line react-hooks/exhaustive-deps
}

const TOOLS = [{ id: "undo", icon: Undo, spec: "Mod+Z", can: "canUndo" }, { id: "redo", icon: Redo, spec: "Mod+Shift+Z", can: "canRedo" }] as const

/** The header's two buttons; nothing while no editor offers a history. Pressing one leaves the focus in the editor. */
export function HistoryButtons() {
  const history = useSyncExternalStore(subscribe, () => current, () => null)
  return history && TOOLS.map(({ id, icon, spec, can }) => (
    <Tooltip key={id} text={`${m(id)} (${keys(spec)})`}><IconButton icon={icon} label={m(id)} isDisabled={!history[can]} preventFocusOnPress onPress={history[id]} /></Tooltip>
  ))
}

/** The same two as the first group of a phone's dock. */
export const historyGroup = (history: History) => (
  <Dock.Group id="history">{TOOLS.map(({ id, icon, spec, can }) => <Dock.Button key={id} id={id} icon={icon} label={m(id)} shortcut={keys(spec)} disabled={!history[can]} onPress={history[id]} />)}</Dock.Group>
)
