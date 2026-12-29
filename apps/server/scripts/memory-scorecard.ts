// Prints the memory scorecard of one database, read-only.
// Usage: bun apps/server/scripts/memory-scorecard.ts <path to zorel.db>
// (the database lives in ZOREL_HOME; a running engine keeps it open, which read-only access allows)
import { Database } from "bun:sqlite"
import { memoryScorecard, type ScorecardFact, type ScorecardReply } from "../src/memory/memory-scorecard"

const path = process.argv[2]
if (!path) {
  console.error("usage: bun apps/server/scripts/memory-scorecard.ts <path to zorel.db>")
  process.exit(1)
}

const db = new Database(path, { readonly: true })
const replies = db
  .query<{ memory_ids: string }, []>("select memory_ids from messages where role = 'assistant' and memory_ids != '[]'")
  .all()
  .map((r): ScorecardReply => ({ memoryIds: JSON.parse(r.memory_ids) }))
const facts = db
  .query<{ id: string; state: ScorecardFact["state"]; replaces: string | null }, []>("select id, state, replaces from memories where kind = 'fact'")
  .all()
  .map((f): ScorecardFact => ({ id: f.id, state: f.state, replaces: f.replaces }))

console.log(JSON.stringify(memoryScorecard(replies, facts), null, 2))
