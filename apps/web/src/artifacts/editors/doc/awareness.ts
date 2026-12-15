// Gives Tiptap's caret plugin the awareness it expects (the y-protocols surface) on top of the room's `RoomAwareness`.
// The room keeps one `Presence` per client; the plugin writes `cursor` (relative positions) into the local one and reads
// `user: { name, color }` from every one, so `user` is derived from the presence (name, hue) and never stored.
import type { LiveRoom, Presence } from "../../shell/types"

/** `#rrggbb` for a hue in degrees: the caret plugin accepts hex colours only. */
export function hueToHex(hue: number, s = 0.65, l = 0.45): string {
  const h = ((hue % 360) + 360) % 360
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return `#${[channel(0), channel(8), channel(4)].map((c) => c.toString(16).padStart(2, "0")).join("")}`
}

/** Which ink reads on a #rrggbb background (by relative luminance); anything else is taken as a mid-tone and gets light ink. */
export function inkOn(hex: string): "dark" | "light" {
  const rgb = /^#([0-9a-f]{6})$/i.exec(hex)?.[1]
  if (!rgb) return "light"
  const lin = (i: number) => {
    const c = parseInt(rgb.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4) > 0.4 ? "dark" : "light"
}

const withUser = (p: Presence) => ({ ...p, user: { name: p.name, color: hueToHex(p.hue) } })

export interface CaretAwareness {
  readonly clientID: number
  readonly states: Map<number, Record<string, unknown>>
  getStates(): Map<number, Record<string, unknown>>
  getLocalState(): Record<string, unknown> | null
  setLocalStateField(field: string, value: unknown): void
  on(event: string, listener: () => void): void
  off(event: string, listener: () => void): void
}

export function caretAwareness(room: LiveRoom): CaretAwareness {
  const clientID = room.doc.clientID
  const local = () => room.awareness.states().get(clientID) ?? null
  const unsubscribe = new Map<() => void, () => void>()
  const getStates = () => new Map([...room.awareness.states()].map(([id, p]) => [id, withUser(p)] as const))
  return {
    clientID,
    get states() {
      return getStates()
    },
    getStates,
    getLocalState: () => {
      const mine = local()
      return mine ? withUser(mine) : null
    },
    // No identity yet (the shell sets it when it joins) or the derived `user` field: nothing to store.
    setLocalStateField(field, value) {
      const mine = local()
      if (mine && field !== "user") room.awareness.setLocal({ ...mine, [field]: value })
    },
    on: (_event, listener) => unsubscribe.set(listener, room.awareness.onChange(listener)),
    off: (_event, listener) => {
      unsubscribe.get(listener)?.()
      unsubscribe.delete(listener)
    }
  }
}
