// A routine's steps as a graph (packages/contracts/src/flow.ts + crates/zorel-model routines/flow/model.rs): a trigger,
// up to 30 steps, paths between them (a condition or an "Ask me" splits into yes and no). Every edit returns a new
// graph; `validate` is the contract's validateFlow, so what the server would refuse shows (on its step) before Save.
// Configs stay plain JSON and go back to the engine exactly as they came.

const MAX_STEPS = 30

export type Kind = "trigger" | "tool" | "agent" | "check" | "condition" | "approval" | "end"
export type Branch = "yes" | "no"
type Config = Record<string, unknown>

export interface Node {
  id: string
  kind: Kind
  x: number
  y: number
  label?: string
  config: Config
}
export interface Edge {
  id: string
  from: string
  to: string
  branch?: Branch
}
export interface Graph {
  nodes: Node[]
  edges: Edge[]
}
/** A step in the list's order: how deep (a split's paths one level in), and which path it starts. */
export interface Item {
  node: Node
  depth: number
  branch: Branch | undefined
}
/** What's wrong, and where: the step and the field (the field names a required one left empty). */
export interface Problem {
  node?: string
  field?: string
  message: string
}

/** The kinds a person can add, in the menu's order. */
export const ADDABLE: readonly Kind[] = ["agent", "tool", "check", "condition", "approval", "end"]

/** What a kind hands on: data, text, a decision (which way to go) or nothing. */
export type Gives = "data" | "text" | "decision" | "nothing"
const GIVES: Record<Kind, Gives> = { trigger: "data", tool: "data", agent: "text", check: "decision", condition: "decision", approval: "decision", end: "nothing" }
export const gives = (kind: Kind): Gives => GIVES[kind]
/** Whether the paths of a kind split into yes and no. */
export const splits = (kind: Kind): boolean => kind === "condition" || kind === "approval"

const DEFAULT_CONFIG: Record<Kind, () => Config> = {
  trigger: () => ({ on: "manual" }),
  tool: () => ({ serverId: "", tool: "", args: {} }),
  agent: () => ({ prompt: "" }),
  check: () => ({ onlyWhen: "" }),
  condition: () => ({ rule: "hasItems", defaultBranch: "yes" }),
  approval: () => ({ summary: "" }),
  end: () => ({})
}

/** A text setting ("" when unset). */
export const text = (n: Node, field: string): string => {
  const v = n.config[field]
  return typeof v === "string" ? v : ""
}

/** A field's value from an earlier step: { "$from": "tool1", "path": "items.0.id" }. */
export function refOf(v: unknown): { from: string; path: string | undefined } | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined
  const o = v as { $from?: unknown; path?: unknown }
  if (typeof o.$from !== "string") return undefined
  return { from: o.$from, path: typeof o.path === "string" ? o.path : undefined }
}

const clone = <T>(v: T): T => structuredClone(v)
const fresh = (taken: Iterable<string>, prefix: string): string => {
  const set = new Set(taken)
  let i = 1
  while (set.has(`${prefix}${i}`)) i += 1
  return `${prefix}${i}`
}

export const node = (g: Graph, id: string): Node | undefined => g.nodes.find((n) => n.id === id)
export const trigger = (g: Graph): Node | undefined => g.nodes.find((n) => n.kind === "trigger")
const outOf = (g: Graph, id: string) => g.edges.filter((e) => e.from === id)
const entering = (g: Graph, id: string) => g.edges.filter((e) => e.to === id)

/** A new routine's first steps: what starts it, an agent with nothing to do yet, the end. */
export function first(triggerConfig: Config): Graph {
  return {
    nodes: [
      { id: "trigger", kind: "trigger", x: 0, y: 0, config: triggerConfig },
      { id: "agent1", kind: "agent", x: 0, y: 160, config: { prompt: "" } },
      { id: "end1", kind: "end", x: 0, y: 320, config: {} }
    ],
    edges: [
      { id: "e1", from: "trigger", to: "agent1" },
      { id: "e2", from: "agent1", to: "end1" }
    ]
  }
}

function withEdge(g: Graph, from: string, to: string, branch?: Branch): Graph {
  const id = fresh(g.edges.map((e) => e.id), "e")
  return { ...g, edges: [...g.edges, { id, from, to, ...(branch && { branch }) }] }
}

/** The steps in the list's order: depth first from the trigger, the yes path before the no one; a shared step shows once. */
export function order(g: Graph): Item[] {
  const out: Item[] = []
  const seen = new Set<string>()
  const visit = (id: string, depth: number, branch: Branch | undefined) => {
    const n = node(g, id)
    if (!n || seen.has(id)) return
    seen.add(id)
    out.push({ node: n, depth, branch })
    const edges = [...outOf(g, id)].sort((a, b) => Number(a.branch === "no") - Number(b.branch === "no"))
    for (const e of edges) visit(e.to, e.branch ? depth + 1 : depth, e.branch)
  }
  const t = trigger(g)
  if (t) visit(t.id, 0, undefined)
  return out
}

/** Steps no path reaches any more (the rest of a branch whose start went) go with it. */
function dropUnreached(g: Graph): Graph {
  const t = trigger(g)
  if (!t) return g
  const seen = new Set([t.id])
  const queue = [t.id]
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const e of outOf(g, id)) if (!seen.has(e.to)) {
      seen.add(e.to)
      queue.push(e.to)
    }
  }
  return { nodes: g.nodes.filter((n) => seen.has(n.id)), edges: g.edges.filter((e) => seen.has(e.from) && seen.has(e.to)) }
}

const ROW = 120
const LANE = 300
/** Positions kept in the saved graph: one row per level, a split's no path one lane right. */
export function layout(g: Graph): Graph {
  const at: Array<[string, number, number]> = []
  const parentOf = new Map(g.edges.filter((e) => e.branch).map((e) => [e.to, e.from]))
  for (const item of order(g)) {
    const parentId = item.branch ? parentOf.get(item.node.id) : undefined
    const parent = parentId === undefined ? undefined : at.find((a) => a[0] === parentId)
    const before = at.at(-1)
    let x = 0
    let y = 0
    if (parent) [x, y] = [parent[1] + (item.branch === "no" ? LANE : 0), parent[2] + ROW]
    else if (before) [x, y] = [before[1], before[2] + ROW]
    const lowest = at.filter((a) => a[1] === x).reduce((m, a) => Math.max(m, a[2] + ROW), y)
    at.push([item.node.id, x, lowest])
  }
  return {
    ...g,
    nodes: g.nodes.map((n) => {
      const p = at.find((a) => a[0] === n.id)
      return p ? { ...n, x: p[1], y: p[2] } : n
    })
  }
}

/**
 * A new step right after `from` (on its `branch` path): what came next now follows the new one (on its yes path when it
 * splits). An end closes the path, so what followed goes. Returns the graph and the new step's id.
 */
export function insertAfter(g: Graph, from: string, kind: Kind, branch?: Branch): { graph: Graph; id: string } {
  const id = fresh(g.nodes.map((n) => n.id), kind)
  const old = g.edges.find((e) => e.from === from && e.branch === branch)
  let next: Graph = {
    nodes: [...g.nodes, { id, kind, x: 0, y: 0, config: DEFAULT_CONFIG[kind]() }],
    edges: g.edges.filter((e) => e !== old)
  }
  next = withEdge(next, from, id, branch)
  if (old && kind !== "end") next = withEdge(next, id, old.to, splits(kind) ? "yes" : undefined)
  return { graph: layout(dropUnreached(next)), id }
}

/** The steps at the positions given (moved on the canvas); nothing else changes. */
export function placed(g: Graph, at: ReadonlyArray<{ id: string; x: number; y: number }>): Graph {
  return { ...g, nodes: g.nodes.map((n) => { const p = at.find((a) => a.id === n.id); return p ? { ...n, x: p.x, y: p.y } : n }) }
}

/**
 * `from` leads (on `branch`, for a split) to `to` instead of where it led: a connection drawn on the canvas. Steps no
 * path reaches any more drop out, as on removal; positions stay where the person put them.
 */
export function rewired(g: Graph, from: string, branch: Branch | undefined, to: string): Graph {
  const kept: Graph = { ...g, edges: g.edges.filter((e) => !(e.from === from && e.branch === branch)) }
  return dropUnreached(withEdge(kept, from, to, branch))
}

/** Removes a step; the step before then leads to the one after (when there was exactly one way on). */
export function remove(g: Graph, id: string): Graph {
  const n = node(g, id)
  if (!n || n.kind === "trigger") return g
  const after = outOf(g, id)
  const next = after.length === 1 ? after[0]!.to : undefined
  const before = entering(g, id)
  let out: Graph = { nodes: g.nodes.filter((x) => x.id !== id), edges: g.edges.filter((e) => e.from !== id && e.to !== id) }
  if (next !== undefined) for (const e of before) out = withEdge(out, e.from, next, e.branch)
  return layout(dropUnreached(out))
}

/** The pair a move swaps: the step and the one after it (down), or the one before and it (up). Plain steps on a straight path only. */
function pair(g: Graph, id: string, down: boolean): [string, string] | undefined {
  let a = id
  if (!down) {
    const into = entering(g, id)
    if (into.length !== 1) return undefined
    a = into[0]!.from
  }
  const aOut = outOf(g, a)
  if (aOut.length !== 1) return undefined
  const b = aOut[0]!.to
  const plain = (x: string) => {
    const n = node(g, x)
    return !!n && n.kind !== "trigger" && n.kind !== "end" && !splits(n.kind)
  }
  return plain(a) && plain(b) && entering(g, b).length === 1 && outOf(g, b).length <= 1 ? [a, b] : undefined
}

export const canMove = (g: Graph, id: string, down: boolean): boolean => pair(g, id, down) !== undefined

/** X → a → b → next becomes X → b → a → next. */
export function moved(g: Graph, id: string, down: boolean): Graph {
  const p = pair(g, id, down)
  if (!p) return g
  const [a, b] = p
  const edges = g.edges.map((e) => {
    if (e.from === a && e.to === b) return { ...e, from: b, to: a }
    if (e.to === a) return { ...e, to: b }
    if (e.from === b) return { ...e, from: a }
    return e
  })
  return layout({ ...g, edges })
}

/** The steps before a node whose value a field can take (they give text or data, and lead to it). */
export function earlierValues(g: Graph, id: string): Node[] {
  const before = new Set<string>()
  const queue = [id]
  for (let x = queue.pop(); x !== undefined; x = queue.pop()) {
    for (const e of entering(g, x)) if (!before.has(e.from)) {
      before.add(e.from)
      queue.push(e.from)
    }
  }
  return order(g).map((i) => i.node).filter((n) => before.has(n.id) && (gives(n.kind) === "text" || gives(n.kind) === "data"))
}

/** Changes one step's settings (`edit` gets a copy of its config). */
export function withConfig(g: Graph, id: string, edit: (config: Config) => void): Graph {
  return { ...g, nodes: g.nodes.map((n) => { if (n.id !== id) return n; const config = clone(n.config && typeof n.config === "object" ? n.config : {}); edit(config); return { ...n, config } }) }
}

// ---------- validation (the contract's validateFlow) ----------

/** Why a path from one kind to another can't be drawn (undefined: it can). */
export function connectionProblem(from: Kind, to: Kind, branch?: Branch): string | undefined {
  if (to === "trigger") return "Nothing can lead into the trigger."
  if (from === "end") return "An end step closes its path."
  if (splits(from) && !branch) return "Choose yes or no for this path."
  if (!splits(from) && branch) return "Only a condition or Ask me splits into yes and no."
  return undefined
}

const blank = (n: Node, field: string) => text(n, field).trim() === ""

/** The field a step can't be saved without (the trigger's depend on what starts it). */
export function required(n: Node): string | undefined {
  switch (n.kind) {
    case "trigger": {
      const on = text(n, "on")
      const watching = on === "watch" || on === "message"
      const checks: Array<[boolean, string]> = [
        [on === "schedule" && blank(n, "cron"), "cron"],
        [on === "once" && blank(n, "date"), "date"],
        [on === "monthly" && typeof n.config.day !== "number", "day"],
        [(on === "once" || on === "monthly") && blank(n, "time"), "time"],
        [watching && blank(n, "serverId"), "serverId"],
        [watching && blank(n, "tool"), "tool"]
      ]
      return checks.find(([missing]) => missing)?.[1]
    }
    case "tool":
      return blank(n, "serverId") ? "serverId" : blank(n, "tool") ? "tool" : undefined
    case "agent":
      return blank(n, "prompt") ? "prompt" : undefined
    case "check":
      return blank(n, "onlyWhen") ? "onlyWhen" : undefined
    case "condition": {
      const rule = text(n, "rule")
      if (rule !== "ask" && !refOf(n.config.input)) return "input"
      if ((rule === "contains" || rule === "equals" || rule === "ask") && blank(n, "arg")) return "arg"
      return undefined
    }
    case "approval":
      return blank(n, "summary") ? "summary" : undefined
    case "end":
      return undefined
  }
}

/** The references a step's settings hold: (field, from, path). */
function refsOf(n: Node): Array<{ field: string; from: string; path: string | undefined }> {
  if (n.kind === "tool") {
    const args = n.config.args
    if (!args || typeof args !== "object") return []
    return Object.entries(args).flatMap(([field, v]) => { const r = refOf(v); return r ? [{ field, from: r.from, path: r.path }] : [] })
  }
  if (n.kind === "condition") {
    const r = refOf(n.config.input)
    return r ? [{ field: "input", from: r.from, path: r.path }] : []
  }
  return []
}

const fail = (message: string, node?: string, field?: string): Problem => ({ message, ...(node !== undefined && { node }), ...(field !== undefined && { field }) })

/** The first thing the server would refuse, on its step and field; null when the steps are fine. */
export function validate(g: Graph): Problem | null {
  const byId = new Map<string, Node>()
  for (const n of g.nodes) {
    if (byId.has(n.id)) return fail("Two steps share this id.", n.id)
    byId.set(n.id, n)
  }
  const triggers = g.nodes.filter((n) => n.kind === "trigger")
  if (triggers.length !== 1) return fail("A routine has exactly one trigger.")
  if (g.nodes.length - 1 > MAX_STEPS) return fail(`A routine has at most ${MAX_STEPS} steps.`)
  const out = new Map<string, Edge[]>()
  for (const e of g.edges) {
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    if (!from || !to) return fail("A path leads to a step that isn't there.", from ? e.from : e.to)
    const problem = connectionProblem(from.kind, to.kind, e.branch)
    if (problem) return fail(problem, e.to)
    const list = out.get(e.from) ?? []
    if (list.some((x) => x.branch === e.branch)) return fail(e.branch ? `The "${e.branch}" path is drawn twice.` : "A step can lead to only one next step.", e.from)
    out.set(e.from, [...list, e])
  }
  // Reachable from the trigger, without a loop; each step knows every step before it.
  const ancestors = new Map<string, Set<string>>()
  const open = new Set<string>()
  const done = new Set<string>()
  const walk = (id: string, before: Set<string>): string | undefined => {
    if (open.has(id)) return id
    const seen = ancestors.get(id) ?? new Set<string>()
    ancestors.set(id, seen)
    for (const a of before) seen.add(a)
    open.add(id)
    for (const e of out.get(id) ?? []) {
      const loop = walk(e.to, new Set([...seen, id]))
      if (loop) return loop
    }
    open.delete(id)
    done.add(id)
    return undefined
  }
  const loop = walk(triggers[0]!.id, new Set())
  if (loop) return fail("This path loops back; repeat work by running the routine again.", loop)
  for (const n of g.nodes) {
    if (!done.has(n.id)) return fail("No path reaches this step.", n.id)
    const field = required(n)
    if (field) return fail("This field is required.", n.id, field)
    for (const { field: f, from, path } of refsOf(n)) {
      if (!ancestors.get(n.id)?.has(from)) return fail("A value can only come from a step before this one.", n.id, f)
      const source = byId.get(from)
      const g2 = source ? gives(source.kind) : undefined
      const problem = !source ? "That step isn't there." : g2 === "decision" || g2 === "nothing" ? "That step gives a decision, not a value." : g2 === "text" && path ? "Only data can be read by a path." : undefined
      if (problem) return fail(problem, n.id, f)
    }
  }
  return null
}
