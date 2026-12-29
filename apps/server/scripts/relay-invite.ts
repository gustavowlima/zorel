// Development only (specs/021-mobile-app/relay.md, "Same network"): prints the invite a phone pairs with through the relay,
// for the data folder in ZOREL_HOME. The relay's address is apps/server/src/devices/relay-address.ts, set for this build first.
// The invite is the zorel://pair link the phone opens (or the same three values in a QR): the relay address of this
// server, a one-time pairing code, and the server's fingerprint.
import { Database } from "bun:sqlite"
import { Effect } from "effect"
import { join } from "node:path"
import { SERVER_KEY, serverIdentity } from "../src/devices/devices"
import { RELAY_URL } from "../src/devices/relay-address"
import { phoneCode } from "../src/devices/relay-devices"
import { fileVault } from "../src/secrets"

if (!RELAY_URL) throw new Error("apps/server/src/devices/relay-address.ts has no relay address: set it for this development build first")
const dataDir = process.env.ZOREL_HOME
if (!dataDir) throw new Error("ZOREL_HOME must name the data folder the desktop server runs with")
const vault = fileVault(dataDir)
const stored = vault.get(SERVER_KEY)
if (!stored) throw new Error("no server identity yet: start the desktop server once with this ZOREL_HOME")
const identity = await Effect.runPromise(serverIdentity(stored, () => Effect.void))
const db = new Database(join(dataDir, "zorel.db"))
db.exec("PRAGMA busy_timeout = 5000")
const code = phoneCode(db).code
db.close()
const url = `${RELAY_URL.replace(/^ws/, "http")}/s/${identity.fingerprint}`
console.log(`zorel://pair?url=${encodeURIComponent(url)}&code=${encodeURIComponent(code)}&fp=${encodeURIComponent(identity.fingerprint)}`)
