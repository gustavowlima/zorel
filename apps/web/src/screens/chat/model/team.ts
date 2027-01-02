// A request's team as a map (spec 066): how each part stands, where its card goes and the lines between them. The server
// gathers the parts (Trace.parts, each after the one that asked for it); these only lay them out. Pure and without React.
import type { Approval, Message, TracePart } from "../types"

/** A part's state as it is drawn: the server's, or that it asks something of the person. */
export type PartLook = TracePart["state"] | "needs"

/** What a part asks the person, the oldest first: requests made in its own turns, not another request's in the same chat. */
export const asksOf = (part: TracePart, approvals: readonly Approval[]): Approval[] =>
  approvals.filter((a) => a.turnId != null && part.turnIds.includes(a.turnId)).sort((a, b) => a.createdAt - b.createdAt)

export const lookOf = (part: TracePart, approvals: readonly Approval[]): PartLook => (asksOf(part, approvals).length > 0 ? "needs" : part.state)

/** Ready out of all that was handed out: who leads is not one of them. */
export function readyOf(parts: readonly TracePart[]): { ready: number; total: number } {
  const given = parts.filter((p) => p.parentId !== null)
  return { ready: given.filter((p) => p.state === "done").length, total: given.length }
}

/** The same work given again to the same agent after this one went wrong. */
export const retryOf = (part: TracePart, parts: readonly TracePart[]): TracePart | undefined =>
  parts.slice(parts.indexOf(part) + 1).find((p) => p.parentId === part.parentId && p.agentId === part.agentId)

/** "1:06", "1:02:09": a clock that runs in place. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const [h, min, sec] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
  const two = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${two(min)}:${two(sec)}` : `${min}:${two(sec)}`
}

// ---------- where things go ----------

export const CARD = { width: 224, height: 68 }
const GAP = 20 // between columns
const BELOW = 48 // from who leads to who it asked: room for the line's turn
const ROW = 84 // from a card to the next under it
const INDENT = 22 // a part of a part
const RING = 11 // where a part's own line leaves its card, from the left
const TURN = 10 // a line's rounded corner

export interface Place {
  part: TracePart
  x: number
  y: number
}
export interface Line {
  id: string
  /** The part it goes to: the line looks as that part stands. */
  to: TracePart
  path: string
}
export interface TeamMap {
  places: Place[]
  lines: Line[]
  /** Where lines leave a card. */
  rings: { id: string; x: number; y: number }[]
  width: number
  height: number
}

/** Who leads stands centred over what it asked for, a column each; a part of a part hangs under its own, a little to the right. Two the person called stand side by side. */
export function mapOf(parts: readonly TracePart[]): TeamMap {
  const kids = (id: string | null) => parts.filter((p) => p.parentId === id)
  const places: Place[] = []
  const lines: Line[] = []
  const rings: TeamMap["rings"] = []

  /** A part and all under it, in one column. Answers how wide it is. */
  const hang = (part: TracePart, x: number, y: number): number => {
    places.push({ part, x, y })
    const own = kids(part.id)
    if (own.length) rings.push({ id: part.id, x: x + RING, y: y + CARD.height })
    let width = CARD.width
    for (const kid of own) {
      const at = Math.max(...places.filter((p) => p.x + CARD.width > x && p.x < x + CARD.width).map((p) => p.y)) + ROW
      const middle = at + CARD.height / 2
      lines.push({ id: kid.id, to: kid, path: `M${x + RING} ${y + CARD.height}V${middle - TURN}Q${x + RING} ${middle} ${x + RING + TURN} ${middle}H${x + INDENT}` })
      width = Math.max(width, INDENT + hang(kid, x + INDENT, at))
    }
    return width
  }

  let left = 0
  for (const lead of kids(null)) {
    const own = kids(lead.id)
    const at = places.length
    places.push({ part: lead, x: left, y: 0 })
    let x = left
    for (const kid of own) x += hang(kid, x, CARD.height + BELOW) + GAP
    const columns = places.slice(at + 1).filter((p) => p.part.parentId === lead.id)
    const first = columns[0]
    const last = columns.at(-1)
    if (first && last) {
      const middle = (first.x + last.x + CARD.width) / 2
      places[at]!.x = middle - CARD.width / 2
      rings.push({ id: lead.id, x: middle, y: CARD.height })
      for (const { part, x: to } of columns) lines.push({ id: part.id, to: part, path: elbow(middle, CARD.height, to + CARD.width / 2, CARD.height + BELOW) })
    }
    left = Math.max(x, left + CARD.width + GAP)
  }
  return {
    places, lines, rings,
    width: Math.max(0, ...places.map((p) => p.x + CARD.width)),
    height: Math.max(0, ...places.map((p) => p.y + CARD.height))
  }
}

/** Down, across and down again, with round corners; straight when one is under the other. */
function elbow(x: number, y: number, toX: number, toY: number): string {
  const side = Math.sign(toX - x)
  const turn = Math.min(TURN, Math.abs(toX - x) / 2)
  if (turn < 1) return `M${x} ${y}V${toY}`
  const middle = (y + toY) / 2
  return `M${x} ${y}V${middle - turn}Q${x} ${middle} ${x + side * turn} ${middle}H${toX - side * turn}Q${toX} ${middle} ${toX} ${middle + turn}V${toY}`
}

// ---------- what of it is on screen ----------

export interface View {
  x: number
  y: number
  zoom: number
}
interface Size {
  width: number
  height: number
}
/** How small and how large the map gets by hand. */
export const ZOOM = { min: 0.2, max: 1.6 }
const CONTROLS = 70 // the floating buttons' room at the bottom
const EDGE = 24

/** All of it, never larger than life. */
export function fitView(map: Size, screen: Size): View {
  const zoom = Math.max(ZOOM.min, Math.min(1, (screen.width - 32) / map.width, (screen.height - CONTROLS - 2 * EDGE) / map.height))
  return { zoom, x: (screen.width - map.width * zoom) / 2, y: Math.max(EDGE, ((screen.height - CONTROLS - map.height * zoom) / 2) * 0.6) }
}

/** A phone starts at who leads, large enough to read: the rest is a finger away. */
export const leadView = (lead: Place, screen: Size): View => ({ zoom: 0.92, x: screen.width / 2 - (lead.x + CARD.width / 2) * 0.92, y: 28 })

/** One card in sight with its panel open: beside it on a computer, where the map keeps to its edges, above it on a phone. */
export function cardView(at: Place, map: Size, screen: Size, zoom: number, phone: boolean): View {
  const z = Math.max(zoom, 0.9)
  const centred = screen.width / 2 - (at.x + CARD.width / 2) * z
  if (phone) return { zoom: z, x: centred, y: EDGE - Math.max(0, at.y - 20) * z }
  return { zoom: z, x: Math.min(16, Math.max(screen.width - map.width * z - 16, centred)), y: Math.min(EDGE, screen.height - CONTROLS - EDGE - (at.y + CARD.height) * z) }
}

// ---------- the way in from the chat ----------

interface AtWork {
  messages: readonly Pick<Message, "role" | "agentId" | "turnId" | "id">[]
  lives: readonly { turnId: string; agentId: string | null }[]
  /** The requests whose tasks somebody is on, or that wait to be. */
  requests: ReadonlySet<string>
}

/** The turn whose map shows a team at work now: the newest request where more than one agent takes part, here or in tasks of their own. */
export function teamAtWork({ messages, lives, requests }: AtWork): string | undefined {
  const asked = messages.flatMap((x, i) => (x.role === "user" ? [i] : []))
  for (const [n, from] of [...asked.entries()].reverse()) {
    const newest = n === asked.length - 1
    const replies = messages.slice(from + 1, asked[n + 1]).filter((x) => x.role === "assistant")
    // What is being written answers the newest message. (One that answers an older request shows the newest: a step apart, never wrong for long.)
    const here = newest ? lives : []
    const turn = replies.find((x) => x.turnId)?.turnId ?? here[0]?.turnId
    if (!turn) continue
    if (requests.has(messages[from]!.id)) return turn
    if (here.length && new Set([...replies, ...here].map((x) => x.agentId)).size > 1) return turn
  }
  return undefined
}
