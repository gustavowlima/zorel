// The `zorel` command on a server's own terminal (plan.ts cliFile puts it there with the update's service, so it isn't on a
// server that can't update itself): what the machine already does, by a name a person remembers. `status` reads files
// anyone may; the others need root and ask for the password through sudo, here, never kept.
import { setLocale, t } from "@zorel/i18n"
import type { ServerUpdate } from "@zorel/contracts"
import { Cause, Effect, Exit, ManagedRuntime } from "effect"
import { asService, type Installed, languageOf } from "./plan"
import { isRoot, logsCommand, Machine } from "./system"

const ROOT = ["update", "pair", "logs"]

function lastUpdate(last: ServerUpdate | undefined, language: Installed["language"]): string {
  if (!last || last.state === "idle") return t("serverCommand.lastNone")
  const when = new Date(last.at).toLocaleString(language, { dateStyle: "short", timeStyle: "short" })
  const version = last.version ?? "Zorel"
  if (last.state === "undone" || last.state === "failed") return `${when} · ${t(`serverCommand.${last.state}`, { reason: last.reason ?? "?" })}`
  return `${when} · ${t(last.state === "done" ? "serverCommand.done" : "serverCommand.running", { version })}`
}

export const status = Effect.fn("cli.status")(function* (i: Installed) {
  const m = yield* Machine
  const up = yield* m.waitUp(3)
  return [`Zorel ${i.version ?? t("serverCommand.unreleased")} · ${t(up ? "serverCommand.up" : "serverCommand.down")}`, i.url, `${t("serverCommand.lastUpdate")}: ${lastUpdate(yield* m.told, i.language)}`].join("\n")
})

/** The update the app's button asks for, by the same service, followed to its end: leaving (Ctrl+C) doesn't stop it. */
export const update = Effect.fn("cli.update")(function* (i: Installed) {
  const m = yield* Machine
  yield* m.askUpdate(i.method)
  yield* m.must(["systemctl", "start", "zorel-update.service"]) // waits for it, also when the request started it already
  const end = yield* m.told
  const version = (yield* m.installed)?.version ?? "?"
  if (end?.state === "done") return { ok: true, text: t(version === i.version ? "serverCommand.latest" : "serverCommand.updated", { version }) }
  return { ok: false, text: t(end?.state === "undone" ? "serverCommand.undone" : "serverCommand.failed", { reason: end?.reason ?? "journalctl -u zorel-update" }) }
})

const main = Effect.fn("cli.main")(function* ([command = "help", ...rest]: ReadonlyArray<string>) {
  const m = yield* Machine
  const i = yield* m.installed
  setLocale(i?.language ?? languageOf(process.env) ?? "en")
  const say = (text: string, ok = true) => Effect.sync(() => { (ok ? console.log : console.error)(text); return ok })
  if (["help", "--help", "-h"].includes(command)) return yield* say(t("serverCommand.help"))
  if (command !== "status" && !ROOT.includes(command)) return yield* say(`${t("serverCommand.unknown", { name: command })}\n\n${t("serverCommand.help")}`, false)
  if (!i) return yield* say(t("serverCommand.missing"), false)
  if (command === "status") return yield* say(yield* status(i))
  if (!isRoot()) {
    if (!Bun.which("sudo")) return yield* say(t("serverCommand.needsRoot"), false)
    return (yield* m.run(["sudo", process.execPath, "cli", command, ...rest], { show: true })).ok
  }
  if (command === "pair") return (yield* m.run(asService(i.method, "pair", ...rest), { show: true })).ok
  if (command === "logs") return (yield* m.run([...logsCommand(i.method).split(" "), "-n", "100", ...(rest.includes("-f") ? ["-f"] : [])], { show: true, env: { SYSTEMD_PAGER: "" } })).ok
  yield* say(t("serverCommand.updating"))
  const end = yield* update(i)
  return yield* say(end.text, end.ok)
})

/** `zorel …` (entry.ts). */
export async function run(args: ReadonlyArray<string>) {
  const runtime = ManagedRuntime.make(Machine.layer)
  const end = await runtime.runPromiseExit(main(args))
  await runtime.dispose()
  if (Exit.isFailure(end)) console.error(t("setup.failed", { reason: String((Cause.squash(end.cause) as Error).message) }))
  process.exit(Exit.isSuccess(end) && end.value ? 0 : 1)
}
