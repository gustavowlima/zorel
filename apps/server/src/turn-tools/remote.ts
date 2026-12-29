// Another computer over SSH (spec 017): the Installer's only. Nothing runs without the person's OK on the exact
// command; a host seen for the first time is trusted only after they compare its key. Never from outside text.
import { Effect } from "effect"
import { Actions } from "#server/access/audit"
import * as Ssh from "#server/computer/ssh"
import { REMOTE_KEY_TOOL, REMOTE_TOOLS } from "#server/computer/ssh"
import { textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const remoteCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { audit, dataDir, askApproval } = rt
  if (agent?.builtin !== "installer" || row.outside) return textResult("Not available here.", true)
  const dir = Ssh.sshDir(dataDir)
  if (name === REMOTE_KEY_TOOL.name) return textResult(yield* Ssh.publicKey(dir))
  const target = Ssh.targetFrom(String(args.target ?? ""))
  const command = String(args.command ?? "").trim()
  if (!target) return textResult("target must be user@host or user@host:port.", true)
  if (!command || command.length > 4000) return textResult("command must be one command of at most 4000 characters.", true)
  yield* Ssh.publicKey(dir)
  const where = Ssh.targetText(target)
  const actor = { type: "agent" as const, id: agent.id }
  const allowed = (o: string) => o === "approved" || o === "always"
  if (!Ssh.isKnown(dir, target)) {
    const key = yield* Ssh.scanHost(target).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("host key scan failed", { host: target.host, port: target.port, cause: e.message }), undefined)))
    if (!key) return textResult(`${target.host} didn't answer on port ${target.port}.`, true)
    const s = yield* step(`Trust ${target.host}`, name, key.fingerprint)
    const card = `${where} answered with this key:\n\n${key.fingerprint}\n\nOn that computer, \`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub\` shows its own. Trust it only if they match.`
    if (!allowed(yield* askApproval(chat, row, agent, s, { kind: "network", tool: name, summary: `Trust ${target.host}?`, args: card, cwd: null, params: { where, fingerprint: key.fingerprint }, about: { what: "host", host: target.host } }))) {
      yield* finish(s, "refused")
      return textResult("The user didn't trust that host's key. Don't connect to it again unless they ask.", true)
    }
    Ssh.trust(dir, key.line)
    yield* audit.record(Actions.sshTrusted, { target: { id: where, name: where }, after: { fingerprint: key.fingerprint }, actor })
    yield* finish(s, "ok")
  }
  const s = yield* step(`On ${target.host}: ${command.replace(/\s+/g, " ").slice(0, 80)}`, name, where)
  if (!allowed(yield* askApproval(chat, row, agent, s, { kind: "command", tool: name, summary: `Run on ${where}`, args: command, cwd: null, params: { where, command }, about: { what: "host", host: target.host } }))) {
    yield* finish(s, "refused")
    return textResult("The user declined this command. Don't run it again without asking.", true)
  }
  onWrite()
  const r = yield* Ssh.runRemote(dir, target, command)
  yield* audit.record(Actions.sshRan, { target: { id: where, name: where }, after: { command: command.slice(0, 500), exit: r.code }, actor })
  yield* finish(s, r.code === 0 ? "ok" : "error", r.output)
  return textResult(`exit ${r.code}\n${r.output}`, r.code !== 0)
})

// What ssh itself couldn't do (not installed, its key not made) is told to the agent.
export const remote: TurnToolModule = {
  defs: REMOTE_TOOLS,
  handle: (ctx, name, args) => remoteCall(ctx, name, args).pipe(Effect.catch((e) => Effect.succeed(textResult(e.message, true))), Effect.provide(ctx.rt.platform))
}
