// `zorel-server signin claude|codex`: the setup wizard's optional step, run as the server's own user. It installs the
// agent CLI where the server looks for it and runs that CLI's own sign-in in this terminal; Zorel never sees the login.
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { setLocale, t } from "@zorel/i18n"
import { Console, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { homedir } from "node:os"
import { join } from "node:path"
import { serviceEnv } from "./system"

const { env, language } = serviceEnv()
setLocale(language)
// Before accounts.ts loads: it reads ZOREL_SERVER once (a server's sign-in shows a code instead of opening a browser).
process.env = env as Record<string, string>

const leave = (code: number) => Effect.sync(() => process.exit(code))

const signIn = Effect.gen(function* () {
  const id = process.argv[3]
  if (id !== "claude" && id !== "codex") return yield* Effect.andThen(Console.error("zorel-server signin claude|codex"), leave(1))
  const [{ terminalSignIn }, { makeClis }, { addCliDirsToPath, which }] = yield* Effect.promise(() => Promise.all([import("#server/accounts/accounts"), import("../cli/install"), import("../cli/path")]))
  addCliDirsToPath()
  yield* Console.log(`\n${t("setup.aiInstalling")}`)
  yield* Effect.scoped(Effect.flatMap(makeClis, (clis) => clis.install(id))).pipe(Effect.catch((e) => Effect.andThen(Console.error(e.message), leave(1))))
  const cli = terminalSignIn(id, process.env.ZOREL_HOME ?? join(homedir(), ".zorel"))
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  // In this terminal's own process group: it reads the code the person pastes.
  const code = yield* spawner.exitCode(ChildProcess.make(which(cli.bin) ?? cli.bin, cli.args, { stdin: "inherit", stdout: "inherit", stderr: "inherit", detached: false, env: cli.env }))
  yield* leave(code)
})

BunRuntime.runMain(signIn.pipe(Effect.provide([BunServices.layer, FetchHttpClient.layer])))
