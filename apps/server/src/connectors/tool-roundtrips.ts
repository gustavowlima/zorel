// Spec 052, phase 0: how many trips to the model connector tools cost today. Reads the recorded turns, steps and model
// calls of a database (read-only) and answers what the next phases would save. It changes nothing and records nothing new.
// What it cannot see: a search through `zorel_find_tools` leaves no step (an internal tool), so empty searches and wrong
// names show only in the `tool.find` and `tool.use` spans; and a model call is countable only where the engine reported its
// requests (`model_calls.estimated = 0`).
import type { Database } from "bun:sqlite"

export interface RoundtripReport {
  days: number
  turns: number
  /** Turns that called at least one connector tool. */
  mcpTurns: number
  /** MCP calls per turn among MCP turns: 1, 2, and 3 or more (a chain, where code mode or fewer trips would show). */
  chain: { one: number; two: number; threePlus: number }
  /** Model requests per turn, among MCP turns whose engine reported them (turns it did not report are in `unreported`). */
  modelCallsPerMcpTurn: number | null
  unreported: number
  /** The share of MCP calls whose tool the same chat had already called before: what pinning tools per chat would serve directly. */
  repeatShare: number | null
  /** Distinct connector tools a chat uses, in the middle (of chats that use any). */
  medianToolsPerChat: number | null
  /** The share of a connector turn's time spent inside connector calls. */
  mcpTimeShare: number | null
  /** The connector tools that fail or are refused most, with how many calls and what share. */
  worst: Array<{ tool: string; calls: number; failed: number }>
}

// A connector tool's step is a "tool" step named `server__tool` (tools.ts exposedName); the engine's own MCP names start with `mcp__`.
const MCP = "s.kind = 'tool' AND s.tool LIKE '%\\_\\_%' ESCAPE '\\' AND s.tool NOT LIKE 'mcp\\_\\_%' ESCAPE '\\'"
const DONE = "t.state IN ('completed', 'failed', 'interrupted')"

const median = (xs: number[]) => (xs.length === 0 ? null : [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]!)
const share = (a: number, b: number) => (b === 0 ? null : a / b)

export function analyzeRoundtrips(db: Database, days = 30, now = Date.now()): RoundtripReport {
  const since = now - days * 86_400_000
  const one = <T>(sql: string, ...args: Array<string | number>) => db.query<T, Array<string | number>>(sql).get(...args) as T

  const turns = one<{ n: number }>(`SELECT count(*) AS n FROM turns t WHERE ${DONE} AND t.created_at >= ?`, since).n

  const perTurn = db.query<{ turnId: string; calls: number }, [number]>(
    `SELECT s.turn_id AS turnId, count(*) AS calls FROM steps s JOIN turns t ON t.id = s.turn_id
     WHERE ${MCP} AND ${DONE} AND t.created_at >= ? GROUP BY s.turn_id`
  ).all(since)
  const chain = { one: 0, two: 0, threePlus: 0 }
  for (const { calls } of perTurn) calls === 1 ? chain.one++ : calls === 2 ? chain.two++ : chain.threePlus++

  const requests = db.query<{ turnId: string; n: number; estimated: number }, [number]>(
    `SELECT m.turn_id AS turnId, count(*) AS n, max(m.estimated) AS estimated FROM model_calls m JOIN turns t ON t.id = m.turn_id
     WHERE ${DONE} AND t.created_at >= ? GROUP BY m.turn_id`
  ).all(since)
  const byTurn = new Map(requests.map((r) => [r.turnId, r]))
  const counted = perTurn.flatMap(({ turnId }) => (byTurn.get(turnId) && byTurn.get(turnId)!.estimated === 0 ? [byTurn.get(turnId)!.n] : []))

  const calls = db.query<{ chatId: string; tool: string; status: string; durationMs: number | null }, [number]>(
    `SELECT t.chat_id AS chatId, s.tool AS tool, s.status AS status, s.duration_ms AS durationMs
     FROM steps s JOIN turns t ON t.id = s.turn_id WHERE ${MCP} AND ${DONE} AND t.created_at >= ? ORDER BY t.chat_id, s.started_at`
  ).all(since)
  const seen = new Set<string>()
  let repeats = 0
  const toolsOf = new Map<string, Set<string>>()
  const failures = new Map<string, { calls: number; failed: number }>()
  for (const c of calls) {
    if (seen.has(`${c.chatId}\0${c.tool}`)) repeats++
    seen.add(`${c.chatId}\0${c.tool}`)
    toolsOf.set(c.chatId, (toolsOf.get(c.chatId) ?? new Set()).add(c.tool))
    const f = failures.get(c.tool) ?? { calls: 0, failed: 0 }
    f.calls++
    if (c.status === "error" || c.status === "refused") f.failed++
    failures.set(c.tool, f)
  }

  const time = one<{ inside: number | null; whole: number | null }>(
    `SELECT sum(x.inside) AS inside, sum(x.whole) AS whole FROM (
       SELECT sum(s.duration_ms) AS inside, max(t.ended_at - t.started_at) AS whole
       FROM steps s JOIN turns t ON t.id = s.turn_id
       WHERE ${MCP} AND ${DONE} AND t.created_at >= ? AND t.started_at IS NOT NULL AND t.ended_at IS NOT NULL AND s.duration_ms IS NOT NULL
       GROUP BY s.turn_id) x`,
    since
  )

  return {
    days,
    turns,
    mcpTurns: perTurn.length,
    chain,
    modelCallsPerMcpTurn: counted.length ? counted.reduce((a, b) => a + b, 0) / counted.length : null,
    unreported: perTurn.length - counted.length,
    repeatShare: share(repeats, calls.length),
    medianToolsPerChat: median([...toolsOf.values()].map((s) => s.size)),
    mcpTimeShare: share(time.inside ?? 0, time.whole ?? 0),
    worst: [...failures].map(([tool, f]) => ({ tool, ...f })).filter((f) => f.failed > 0).sort((a, b) => b.failed - a.failed).slice(0, 5)
  }
}

const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 100)}%`)
export const formatRoundtrips = (r: RoundtripReport): string =>
  [
    `Connector tool use, last ${r.days} days (spec 052, phase 0)`,
    `  turns: ${r.turns}; with a connector call: ${r.mcpTurns} (${pct(share(r.mcpTurns, r.turns))})`,
    `  calls per such turn: 1 → ${r.chain.one}, 2 → ${r.chain.two}, 3 or more → ${r.chain.threePlus}`,
    `  model requests per such turn: ${r.modelCallsPerMcpTurn === null ? "n/a" : r.modelCallsPerMcpTurn.toFixed(1)} (${r.unreported} turns whose engine did not report them)`,
    `  calls to a tool the chat had already used: ${pct(r.repeatShare)}; tools per chat, median: ${r.medianToolsPerChat ?? "n/a"}`,
    `  time inside connector calls, of those turns: ${pct(r.mcpTimeShare)}`,
    ...(r.worst.length ? ["  failing most:", ...r.worst.map((w) => `    ${w.tool}: ${w.failed} of ${w.calls}`)] : []),
    "  Not here (spans only): searches that found nothing, calls by a wrong name. See `tool.find` / `tool.use`."
  ].join("\n")
