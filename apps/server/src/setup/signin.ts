// `zorel-server signin claude|codex`: the setup wizard's optional step, run as the server's own user. It installs the
// agent CLI where the server looks for it and runs that CLI's own sign-in in this terminal; Zorel never sees the login.
import { setLocale, t } from "@zorel/i18n"
import { homedir } from "node:os"
import { join } from "node:path"
import { serviceEnv } from "./system.ts"

const { env, language } = serviceEnv()
setLocale(language)
// Before accounts.ts loads: it reads ZOREL_SERVER once (a server's sign-in shows a code instead of opening a browser).
process.env = env as Record<string, string>

const id = process.argv[3]
if (id !== "claude" && id !== "codex") {
  console.error("zorel-server signin claude|codex")
  process.exit(1)
}
const { terminalSignIn } = await import("../accounts.ts")
const { installCli } = await import("../cli/install.ts")
const { addCliDirsToPath, which } = await import("../cli/path.ts")

addCliDirsToPath()
console.log(`\n${t("setup.aiInstalling")}`)
const got = await installCli(id)
if (!got.ok) {
  console.error(got.error)
  process.exit(1)
}
const signIn = terminalSignIn(id, process.env.ZOREL_HOME ?? join(homedir(), ".zorel"))
process.exit(await Bun.spawn([which(signIn.bin) ?? signIn.bin, ...signIn.args], { stdio: ["inherit", "inherit", "inherit"], env: signIn.env }).exited)
