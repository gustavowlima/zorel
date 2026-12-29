// What was sent from this phone and each chat hasn't echoed yet, kept outside the screen so leaving a chat doesn't lose
// an unsent message, and a result that arrives afterwards still lands. `box` names the device and the chat.
// shortcut: memory only: it survives moving around the app, not a restart of it.
import type { Outgoing } from "./view"

const boxes = new Map<string, ReadonlyArray<Outgoing>>()
const watchers = new Set<() => void>()
const none: ReadonlyArray<Outgoing> = []

export const outboxOf = (box: string) => boxes.get(box) ?? none
export const watchOutbox = (watch: () => void) => (watchers.add(watch), () => void watchers.delete(watch))
export function setOutbox(box: string, change: (all: ReadonlyArray<Outgoing>) => ReadonlyArray<Outgoing>) {
  boxes.set(box, change(outboxOf(box)))
  for (const watch of watchers) watch()
}

/** Shows the message as on its way, then as sent or failed. */
export function deliver(box: string, out: Outgoing, send: () => Promise<unknown>): Promise<boolean> {
  const mark = (state: Outgoing["state"]) => setOutbox(box, (all) => all.map((o) => (o.clientId === out.clientId ? { ...o, state } : o)))
  setOutbox(box, (all) => [...all.filter((o) => o.clientId !== out.clientId), { ...out, state: "sending" }])
  return send().then(
    () => (mark("sent"), true),
    () => (mark("failed"), false)
  )
}
