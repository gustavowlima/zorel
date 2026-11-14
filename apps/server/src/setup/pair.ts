// `zorel-server pair [name]`: run on the server (it reads the server's own data), it prints a one-time code to type in
// the desktop app's "Add a server…" with the server's address. With no owner yet, the code makes the first owner (they
// type their name in the app); after that it's for the owner's new computer, or for the person called [name]. Whoever
// can run it already controls the server, so the device it pairs starts active. A direct install's settings come from
// /etc/zorel/zorel.env; Docker runs it inside the container (docker exec).
import { Database } from "bun:sqlite"
import { setLocale, t } from "@zorel/i18n"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { issueCode } from "../pairing.ts"
import { ETC, envOf, languageOf } from "./plan.ts"

const file = join(ETC, "zorel.env")
const env = { ...(existsSync(file) ? envOf(readFileSync(file, "utf8")) : {}), ...process.env }
setLocale(languageOf(env) ?? "en")
const home = env.ZOREL_HOME ?? join(homedir(), ".zorel")
const db = new Database(join(home, "zorel.db"))
db.exec("PRAGMA busy_timeout = 5000")

const OWNER_INVITE_MS = 60 * 60 * 1000
const MEMBER = "SELECT u.id, u.name FROM auth_users u JOIN auth_members m ON m.userId = u.id"
const hasTeam = !!db.query("SELECT 1 FROM sqlite_master WHERE name = 'auth_members'").get() && !!db.query(`${MEMBER} WHERE m.role LIKE '%owner%' LIMIT 1`).get()
const name = process.argv.slice(3).join(" ").trim()
const address = env.ZOREL_PUBLIC_URL ?? ""
const show = (title: string, code: string, how: string) => console.log(`\n${title}\n\n  ${t("setup.pairAddress")}  ${address}\n  ${t("setup.pairCode")}  ${code}\n\n${how}\n`)

if (!hasTeam) {
  show(t("setup.pairOwner"), issueCode(db, { role: "owner" }, OWNER_INVITE_MS).code, t("setup.pairHowOwner"))
} else {
  const person = (name ? db.query(`${MEMBER} WHERE lower(u.name) = lower(?) LIMIT 1`).get(name) : db.query(`${MEMBER} WHERE m.role LIKE '%owner%' LIMIT 1`).get()) as { id: string; name: string } | null
  if (!person) {
    console.error(t("setup.pairNoPerson", { name }))
    process.exit(1)
  }
  show(t("setup.pairFor", { name: person.name }), issueCode(db, { personId: person.id }).code, t("setup.pairHow"))
}
