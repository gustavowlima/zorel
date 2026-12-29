// Spec 052, phase 0: bun apps/server/scripts/tool-roundtrips.ts <path to zorel.db> [days]
// Reads the database read-only and prints how many trips connector tools cost. Run it on someone's database only with their say-so.
import { Database } from "bun:sqlite"
import { analyzeRoundtrips, formatRoundtrips } from "../src/connectors/tool-roundtrips"

const [path, days] = process.argv.slice(2)
if (!path) {
  console.error("usage: bun apps/server/scripts/tool-roundtrips.ts <zorel.db> [days]")
  process.exit(2)
}
const db = new Database(path, { readonly: true })
try {
  console.log(formatRoundtrips(analyzeRoundtrips(db, days ? Number(days) : 30)))
} finally {
  db.close()
}
