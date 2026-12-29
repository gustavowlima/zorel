// `zorel-server pair [name]`: run on the server (it reads the server's own data), it prints an invite link to paste in
// the desktop app's "Add a server…" (it carries the address, the one-time code and the fingerprint of the server's
// identity key, so the app checks it reached this server), then the address and the code for typing by hand. With no owner yet, the code makes the first owner (they
// type their name in the app); after that it's for the owner's new computer, or for the person called [name]. Whoever
// can run it already controls the server, so the device it pairs starts active. A direct install's settings come from
// /etc/zorel/zorel.env; Docker runs it inside the container (docker exec).
import { Database } from "bun:sqlite"
import { setLocale, t } from "@zorel/i18n"
import { Effect } from "effect"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { SERVER_KEY, serverIdentity } from "#server/devices/devices"
import { issueCode, pairingOffer } from "#server/devices/pairing"
import { fileVault } from "../secrets"
import { serviceEnv } from "./system"

const { env, language } = serviceEnv()
setLocale(language)
const home = env.ZOREL_HOME ?? join(homedir(), ".zorel")
const db = new Database(join(home, "zorel.db"))
db.exec("PRAGMA busy_timeout = 5000")

const OWNER_INVITE_MS = 60 * 60 * 1000
const MEMBER = "SELECT u.id, u.name FROM auth_users u JOIN auth_members m ON m.userId = u.id"
const hasTeam = !!db.query("SELECT 1 FROM sqlite_master WHERE name = 'auth_members'").get() && !!db.query(`${MEMBER} WHERE m.role LIKE '%owner%' LIMIT 1`).get()
const name = process.argv.slice(3).join(" ").trim()
const address = URL.parse(env.ZOREL_PUBLIC_URL ?? "")?.origin ?? ""
// The identity key the running server made (only read: a server that never ran has none yet, and then no link).
const stored = existsSync(join(home, "vault.key")) ? fileVault(home).get(SERVER_KEY) : undefined
const fp = stored ? (await Effect.runPromise(serverIdentity(stored, () => Effect.void))).fingerprint : undefined
const show = (title: string, made: { code: string; expiresAt: number }, how: string, page?: { label: string; path: string }) => {
  const link = address && fp ? `  ${t("setup.pairInvite")}  ${pairingOffer(made, { url: address, fp }).link}\n\n` : ""
  const web = page && address ? `  ${page.label}  ${address}${page.path}?code=${made.code}\n\n` : "" // the web build's page opens with the code filled in
  console.log(`\n${title}\n\n${link}${web}  ${t("setup.pairAddress")}  ${address}\n  ${t("setup.pairCode")}  ${made.code}\n\n${how}\n`)
}

if (!hasTeam) {
  show(t("setup.pairOwner"), issueCode(db, { role: "owner" }, OWNER_INVITE_MS), t("setup.pairHowOwner"), { label: t("setup.pairBrowser"), path: "/join" })
} else {
  const person = (name ? db.query(`${MEMBER} WHERE lower(u.name) = lower(?) LIMIT 1`).get(name) : db.query(`${MEMBER} WHERE m.role LIKE '%owner%' LIMIT 1`).get()) as { id: string; name: string } | null
  if (!person) {
    console.error(t("setup.pairNoPerson", { name }))
    process.exit(1)
  }
  show(t("setup.pairFor", { name: person.name }), issueCode(db, { personId: person.id }), t("setup.pairHow"), env.ZOREL_WEB_DIR ? { label: t("setup.pairPassword"), path: "/reset" } : undefined)
}
